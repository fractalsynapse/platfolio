# Release preparation prefixes the exact signed package pin and approved public publisher keys.
set -eu
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

[ "$(id -u)" = 0 ] || fail 'Run the migration with sudo on the enrolled runner.'
[ "$(uname -m)" = x86_64 ] && command -v dpkg-deb >/dev/null ||
  fail 'Use this migration download on an enrolled x86-64 DEB runner.'
for tool in openssl flock; do
  command -v "$tool" >/dev/null || fail "Install $tool before running the migration."
done

install -d -m 0700 /run/platfolio-publisher-migration
exec 9>/run/platfolio-publisher-migration/lock
flock -n 9 || fail 'The publisher migration is already running.'
data=/var/lib/platfolio-server-updater
[ ! -L "$data" ] && [ "$(stat -c '%u:%a' "$data")" = '0:700' ] ||
  fail 'The existing Server updater directory must be root-owned and private.'
work=$(mktemp -d "$data/migration.XXXXXX")
timer=platfolio-server-updater.timer
resume_timer=no
cleanup() {
  status=$?
  trap - EXIT
  if [ "$resume_timer" = yes ]; then
    systemctl start "$timer" || status=1
  fi
  rm -r -- "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

bundle=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
package="$bundle/${package_url##*/}"
if [ -e "$package" ] || [ -e "$package.sig" ]; then
  [ -f "$package" ] && [ ! -L "$package" ] && [ -f "$package.sig" ] && [ ! -L "$package.sig" ] ||
    fail 'Copy both the reviewed package and its detached signature alongside the migration script.'
  head -c 134217729 -- "$package" > "$work/runner.deb"
  head -c 65 -- "$package.sig" > "$work/runner.sig"
else
  command -v curl >/dev/null || fail 'Install curl or copy the signed migration bundle to this runner.'
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --max-time 120 --max-filesize 134217728 --output "$work/runner.deb" "$package_url"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --max-time 30 --max-filesize 64 --output "$work/runner.sig" "$package_url.sig"
fi
printf '%s  %s\n' "$package_sha" "$work/runner.deb" | sha256sum --check --status ||
  fail 'The native package digest differs from the reviewed release.'
[ "$(wc -c < "$work/runner.sig")" -eq 64 ] || fail 'The detached native signature has an unexpected size.'
printf '\060\052\060\005\006\003\053\145\160\003\041\000' > "$work/publisher.der"
printf '%s=' "$replacement_key" | tr '_-' '/+' | base64 --decode >> "$work/publisher.der"
openssl pkeyutl -verify -pubin -keyform DER -inkey "$work/publisher.der" \
  -sigfile "$work/runner.sig" -rawin -in "$work/runner.deb" >/dev/null ||
  fail 'The reviewed replacement publisher did not sign the native package.'

dpkg-deb --extract "$work/runner.deb" "$work/extracted"
runner="$work/extracted/usr/bin/platfolio-server-runner"
[ "$("$runner" --version)" = "platfolio-server-runner $release_version" ] ||
  fail 'The verified package contains a different runner version.'

if systemctl is-active --quiet "$timer"; then
  resume_timer=yes
  systemctl stop "$timer"
fi
case "$(systemctl show --property=ActiveState --value platfolio-server-updater.service)" in
  inactive|failed) ;;
  *) fail 'The current updater is busy. Wait for it to finish, then run this migration again.' ;;
esac
"$runner" prepare-native-publisher-migration "$issuer_api" "$previous_key" "$replacement_key"
systemctl start "$timer" || fail 'The publisher was verified, but the fleet updater timer could not start.'
resume_timer=no
printf '%s\n' 'Publisher verified. The runner will use its existing fleet approval to apply the assigned release.'
