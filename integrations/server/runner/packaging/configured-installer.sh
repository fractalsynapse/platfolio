[ "$#" -eq 0 ] || { printf '%s\n' 'Run this configured installer without arguments.' >&2; exit 2; }
[ "$(id -u)" -eq 0 ] && [ -d /run/systemd/system ] || { printf '%s\n' 'Run with sudo on a booted Linux host.' >&2; exit 2; }
[ ! -e /etc/platfolio-server-runner/config.json ] || {
  printf '%s\n' 'Use a reviewed migration for the existing legacy runner.' >&2; exit 2;
}
. /etc/os-release
case "$ID:${VERSION_ID%%.*}" in
  debian:12|debian:13) family=debian; format=deb ;;
  rhel:9|rhel:10) family=rhel; format=rpm ;;
  *) printf '%s\n' 'Use Debian 12 or 13, or RHEL 9 or 10.' >&2; exit 2 ;;
esac
case "$(uname -m)" in
  x86_64) architecture=x86_64 ;;
  aarch64) architecture=arm64 ;;
  *) printf '%s\n' 'This architecture has no Server runner package.' >&2; exit 2 ;;
esac
[ "$target_platform" = "$family-$architecture" ] || { printf '%s\n' 'Download setup for this operating system and CPU.' >&2; exit 2; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 130' HUP INT TERM
download() {
  curl --fail --silent --show-error --proto '=https' --proto-redir '=https' --location --max-redirs 3 --max-time 180 --max-filesize 134217728 "$1" -o "$2"
}
if [ "$format" = deb ]; then
  apt-get update
  apt-get install -y ca-certificates curl openssl
else
  dnf install -y ca-certificates curl openssl
fi
package="$work/runner.$format"
download "$package_url" "$package"
download "$package_url.sig" "$work/runner.sig"
printf '%s  %s\n' "$package_digest" "$package" | sha256sum -c --status
{
  printf '\060\052\060\005\006\003\053\145\160\003\041\000'
  printf '%s=' "$package_key" | tr '_-' '/+' | base64 -d
} > "$work/publisher.der"
openssl pkeyutl -verify -pubin -keyform DER -inkey "$work/publisher.der" -rawin -in "$package" -sigfile "$work/runner.sig"
if [ "$format" = deb ]; then dpkg -i "$package"; else rpm -U --replacepkgs "$package"; fi
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  if [ "$format" = deb ]; then
    install -d -m 0755 /etc/apt/keyrings
    download 'https://download.docker.com/linux/debian/gpg' "$work/docker.asc"
    install -m 0644 "$work/docker.asc" /etc/apt/keyrings/platfolio-docker.asc
    printf '%s\n' "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/platfolio-docker.asc] https://download.docker.com/linux/debian $VERSION_CODENAME stable" \
      >/etc/apt/sources.list.d/platfolio-docker.list
    apt-get update
    apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  else
    dnf install -y dnf-plugins-core
    dnf config-manager --add-repo 'https://download.docker.com/linux/rhel/docker-ce.repo'
    dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  fi
fi
systemctl enable --now docker.service
printf '%s' "$profile_envelope" | base64 -d | /usr/bin/platfolio-server-runner managed-install
unset profile_envelope
