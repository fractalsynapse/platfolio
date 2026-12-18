[ "$#" -eq 0 ] || { printf '%s\n' 'Run this configured installer without arguments.' >&2; exit 2; }
[ "$(id -u)" -eq 0 ] && [ -d /run/systemd/system ] || { printf '%s\n' 'Run with sudo on a booted Linux host.' >&2; exit 2; }
[ ! -e /etc/platfolio-server-runner/config.json ] || {
  printf '%s\n' 'Use a reviewed migration for the existing legacy runner.' >&2; exit 2;
}
select_runner_package
if [ "${discovery:-0}" = 1 ]; then
  if [ -e /etc/platfolio-server-runner/managed-engine.json ] || [ -e /var/lib/platfolio-server-runner/managed-setup.json ]; then
    printf '%s\n' 'Use a reviewed change for the existing Server runner.' >&2
    exit 2
  fi
  case "$family-$architecture" in
    debian-x86_64) package_url=$package_url_debian_x86_64; package_digest=$package_digest_debian_x86_64 ;;
    debian-arm64) package_url=$package_url_debian_arm64; package_digest=$package_digest_debian_arm64 ;;
    rhel-x86_64) package_url=$package_url_rhel_x86_64; package_digest=$package_digest_rhel_x86_64 ;;
    rhel-arm64) package_url=$package_url_rhel_arm64; package_digest=$package_digest_rhel_arm64 ;;
  esac
else
  [ "$target_platform" = "$family-$architecture" ] || { printf '%s\n' 'Download setup for this operating system and CPU.' >&2; exit 2; }
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 130' HUP INT TERM
download() {
  curl --fail --silent --show-error --proto '=https' --proto-redir '=https' --location --max-redirs 3 --max-time 180 --max-filesize 134217728 "$1" -o "$2"
}
if ! install_runner_prerequisites || ! command -v curl >/dev/null 2>&1 || ! command -v openssl >/dev/null 2>&1; then
  printf '%s\n' 'Could not install curl and OpenSSL. Check the host’s operating system repositories and run this download again.' >&2
  exit 2
fi
if [ "${discovery:-0}" = 1 ]; then
  {
    printf '\060\052\060\005\006\003\053\145\160\003\041\000'
    printf '%s=' "$profile_key" | tr '_-' '/+' | base64 -d
  } > "$work/issuer.der"
  printf '%s' "$profile_signature" | base64 -d > "$work/profile.sig"
  printf '%s' "$profile_bytes" | base64 -d > "$work/profile.bytes"
  openssl pkeyutl -verify -pubin -keyform DER -inkey "$work/issuer.der" -rawin -in "$work/profile.bytes" -sigfile "$work/profile.sig"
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
ensure_runner_docker
install_runner_package "$package"
systemctl enable --now docker.service
command=managed-install
if [ "${discovery:-0}" = 1 ]; then command=discovery-install; fi
printf '%s' "$profile_envelope" | base64 -d | /usr/bin/platfolio-server-runner "$command"
unset profile_envelope
