#!/bin/sh
# Install the read grant and signed updater bootstrap from a runner's local console.
set -eu
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'Run with sudo on a reviewed staging runner.'
[ "$#" -eq 4 ] || fail 'Pass the staging API, private R2 directory, protected build receipt, and native publisher public key.'
api=$1
origin=$2
receipt=$3
publisher=$4
printf '%s\n' "$receipt" | grep -Eq '^server-[1-9][0-9]*-[1-9][0-9]*$' || fail 'Use the protected build receipt.'
printf '%s\n' "$publisher" | grep -Eq '^[A-Za-z0-9_-]{43}$' || fail 'Use the reviewed public publisher key.'
printf '%s\n' "$origin" | grep -Eq '^https://[a-f0-9]{32}(\.(eu|fedramp|us))?\.r2\.cloudflarestorage\.com/[a-z0-9-]+/([a-zA-Z0-9_-]+/)+$' ||
  fail 'Use the exact private R2 artifact directory with a trailing slash.'
version=$(printf '%s' "${receipt#server-}" | tr '-' '.')
format=$(cat /usr/share/platfolio-server-runner/package-format)
case "$(uname -m)" in
  x86_64) arch=x86_64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) fail 'Use a supported native runner architecture.' ;;
esac
case "$format" in
  deb) command -v dpkg-deb >/dev/null || fail 'Install dpkg-deb on this runner.' ;;
  rpm) command -v rpm2cpio >/dev/null && command -v cpio >/dev/null || fail 'Install rpm2cpio and cpio on this runner.' ;;
  *) fail 'Use an enrolled DEB or RPM runner.' ;;
esac
for tool in curl openssl flock; do
  command -v "$tool" >/dev/null || fail "Install $tool before preparing the staging reader."
done

data=/var/lib/platfolio-server-updater
[ ! -L "$data" ] && [ "$(stat -c '%u:%a' "$data")" = '0:700' ] || fail 'Use the existing private runner updater directory.'
exec 9>"$data/candidate-reader.lock"
flock -n 9 || fail 'Another staging reader setup is running.'
work=$(mktemp -d "$data/reader.XXXXXX")
timer=platfolio-server-updater.timer
grant=/etc/platfolio-server-runner/staging-artifact-reader.json
resume_timer=no
reading_secret=no
replaced_grant=no
cleanup() {
  status=$?
  trap - EXIT
  if [ "$reading_secret" = yes ]; then stty echo </dev/tty || :; fi
  if [ "$replaced_grant" = yes ]; then
    if [ -f "$work/original" ]; then install -m 0600 "$work/original" "$grant"; else rm -f "$grant"; fi
  fi
  if [ "$resume_timer" = yes ]; then systemctl start "$timer" || status=1; fi
  rm -rf -- "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

read_grant() {
  printf 'Bucket-scoped R2 read access key: ' >/dev/tty
  IFS= read -r access </dev/tty
  printf 'Bucket-scoped R2 read secret: ' >/dev/tty
  reading_secret=yes
  stty -echo </dev/tty
  IFS= read -r secret </dev/tty
  stty echo </dev/tty
  reading_secret=no
  printf '\n' >/dev/tty
}
saved_grant=no
if [ -e "$grant" ] || [ -L "$grant" ]; then
  [ ! -L "$grant" ] && [ "$(stat -c '%u:%a' "$grant")" = '0:600' ] || fail 'Use a root-owned private staging grant file.'
  # Both versions of this setup script write the same private one-line document.
  saved_origin=$(sed -n 's/^{"origin":"\([^"]*\)","accessKeyId":.*$/\1/p' "$grant")
  [ "$saved_origin" = "$origin" ] || fail 'Use the configured staging artifact directory.'
  access=$(sed -n 's/^{"origin":"[^"]*","accessKeyId":"\([0-9a-fA-F]*\)","secretAccessKey":.*$/\1/p' "$grant")
  secret=$(sed -n 's/^{"origin":"[^"]*","accessKeyId":"[^"]*","secretAccessKey":"\([0-9a-fA-F]*\)"}$/\1/p' "$grant")
  saved_grant=yes
  printf '%s\n' 'Using the existing bucket-scoped read grant.'
else
  read_grant
fi
download() {
  printf 'user = "%s:%s"\n' "$access" "$secret" |
    curl -q --config - --aws-sigv4 'aws:amz:auto:s3' --fail --silent --show-error \
      --proto '=https' --max-time 120 --max-filesize "$3" --output "$2" "$1"
}
package="${origin}${receipt}/platfolio-server-runner-$arch.$format"
fetch_package() {
  printf '%s\n' "$access" | grep -Eq '^[0-9a-fA-F]{32}$' &&
    printf '%s\n' "$secret" | grep -Eq '^[0-9a-fA-F]{64}$' &&
    download "$package" "$work/package" 134217728 &&
    download "$package.sig" "$work/signature" 64
}
if ! fetch_package; then
  [ "$saved_grant" = yes ] || fail 'Check the R2 read grant and candidate availability.'
  printf '%s\n' 'The saved grant could not read the candidate. Enter a current bucket-scoped grant.'
  read_grant
  fetch_package || fail 'Check the R2 read grant and candidate availability.'
fi
printf '\060\052\060\005\006\003\053\145\160\003\041\000' > "$work/publisher.der"
printf '%s=' "$publisher" | tr '_-' '/+' | base64 --decode >> "$work/publisher.der"
openssl pkeyutl -verify -pubin -keyform DER -inkey "$work/publisher.der" -rawin \
  -sigfile "$work/signature" -in "$work/package" >/dev/null || fail 'The staging publisher did not sign this package.'
case "$format" in
  deb) dpkg-deb --extract "$work/package" "$work/extracted" ;;
  rpm)
    mkdir "$work/extracted"
    rpm2cpio "$work/package" > "$work/package.cpio"
    (cd "$work/extracted" && cpio -id --quiet --no-absolute-filenames './usr/bin/platfolio-server-runner' < "$work/package.cpio")
    ;;
esac
runner="$work/extracted/usr/bin/platfolio-server-runner"
[ "$("$runner" --version)" = "platfolio-server-runner 0.$version" ] || fail 'The signed package is for a different candidate receipt.'
if systemctl is-active --quiet "$timer"; then
  resume_timer=yes
  systemctl stop "$timer"
fi
case "$(systemctl show --property=ActiveState --value platfolio-server-updater.service)" in
  inactive|failed) ;;
  *) fail 'The updater is busy. Wait for it to finish before continuing.' ;;
esac

if [ -e "$grant" ] || [ -L "$grant" ]; then
  [ ! -L "$grant" ] && [ "$(stat -c '%u:%a' "$grant")" = '0:600' ] || fail 'Use a root-owned private staging grant file.'
  install -m 0600 "$grant" "$work/original"
fi
printf '{"origin":"%s","accessKeyId":"%s","secretAccessKey":"%s"}\n' "$origin" "$access" "$secret" > "$work/grant"
unset access secret
replaced_grant=yes
install -m 0600 "$work/grant" "$grant"
"$runner" prepare-staging-candidate-reader "$api" "$origin" "$publisher"
replaced_grant=no
systemctl start "$timer"
resume_timer=no
printf '%s\n' 'Authenticated staging download and native publisher verified. The installed runner is ready to receive an approved candidate assignment.'
