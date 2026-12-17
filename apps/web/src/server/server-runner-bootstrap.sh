set -eu
umask 077
[ "$(id -u)" -eq 0 ] || { echo 'Run the installer with sudo.' >&2; exit 2; }
[ -d /run/systemd/system ] || { echo 'Run the installer on a booted Linux server using systemd.' >&2; exit 2; }

team= domain= listen_address= owner= certificate= certificate_key= cloudflare_credentials= unattended=no code= agreed=no
while [ "$#" -gt 0 ]; do
  case "$1" in
    --code-stdin) unattended=yes; shift; continue ;;
    --agree-acme-terms) agreed=yes; shift; continue ;;
  esac
  [ "$#" -ge 2 ] || exit 2
  case "$1" in
    --team) team=$2 ;;
    --domain) domain=$2 ;;
    --listen-address) listen_address=$2 ;;
    --owner) owner=$2 ;;
    --certificate) certificate=$2 ;;
    --certificate-key) certificate_key=$2 ;;
    --cloudflare-credentials) cloudflare_credentials=$2 ;;
    *) echo 'Unknown installer argument.' >&2; exit 2 ;;
  esac
  shift 2
done

prompt() {
  printf '%s: ' "$1" >/dev/tty
  IFS= read -r answer </dev/tty
  printf '%s' "$answer"
}
if [ "$unattended" = yes ]; then
  [ -n "$team" ] && [ -n "$domain" ] && [ -n "$listen_address" ] && [ -n "$owner" ] || {
    echo 'Supply the team, DNS domain, private listen address and owner for unattended setup.' >&2; exit 2;
  }
  IFS= read -r code
fi
[ -n "$team" ] || team=$(prompt 'Hub team ID')
[ -n "$domain" ] || domain=$(prompt 'Private DNS domain for workspaces')
[ -n "$listen_address" ] || listen_address=$(prompt 'Private host address for HTTPS ingress')
[ -n "$owner" ] || owner=$(prompt 'Local workspace owner email')
tls=existing
if [ -n "$cloudflare_credentials" ]; then
  tls=cloudflare
elif [ "$unattended" = no ] && [ -z "$certificate$certificate_key" ]; then
  tls=$(prompt 'TLS setup (existing or cloudflare, default existing)')
  tls=${tls:-existing}
fi
case "$tls" in
  existing)
    if [ "$unattended" = no ]; then
      [ -n "$certificate" ] || certificate=$(prompt 'Absolute path to the wildcard TLS certificate')
      [ -n "$certificate_key" ] || certificate_key=$(prompt 'Absolute path to the wildcard TLS private key')
    fi
    case "$certificate:$certificate_key" in /*:/*) ;; *) echo 'Supply absolute certificate and key paths.' >&2; exit 2 ;; esac
    [ -r "$certificate" ] && [ -r "$certificate_key" ] || { echo 'Check the TLS certificate and key paths.' >&2; exit 2; }
    ;;
  cloudflare)
    [ -z "$certificate$certificate_key" ] || { echo 'Choose Cloudflare TLS or supply existing certificate paths.' >&2; exit 2; }
    [ -n "$cloudflare_credentials" ] || cloudflare_credentials=$(prompt 'Absolute path to the root-only Cloudflare credentials file')
    case "$cloudflare_credentials" in /*) ;; *) echo 'Use an absolute Cloudflare credentials path.' >&2; exit 2 ;; esac
    [ -r "$cloudflare_credentials" ] || { echo 'Check the Cloudflare credentials path.' >&2; exit 2; }
    if [ "$agreed" = no ] && [ "$unattended" = no ]; then
      printf '%s\n' 'Let’s Encrypt Subscriber Agreement: https://letsencrypt.org/repository/' >/dev/tty
      case "$(prompt 'Accept the subscriber agreement to request the certificate? [y/N]')" in y|Y|yes) agreed=yes ;; esac
    fi
    [ "$agreed" = yes ] || { echo 'Accept the Let’s Encrypt Subscriber Agreement to use Cloudflare TLS. In unattended setup pass --agree-acme-terms after accepting it.' >&2; exit 2; }
    ;;
  *) echo 'Choose existing or cloudflare for TLS setup.' >&2; exit 2 ;;
esac

. /etc/os-release
case "$ID:${VERSION_ID%%.*}" in
  debian:12|debian:13) format=deb ;;
  rhel:9|rhel:10) format=rpm ;;
  *) echo 'Use Debian 12 or 13, or RHEL 9 or 10.' >&2; exit 2 ;;
esac
case "$(uname -m)" in
  x86_64|aarch64) architecture=$(uname -m | sed 's/aarch64/arm64/') ;;
  *) echo 'Use an x86_64 or arm64 server.' >&2; exit 2 ;;
esac
work=$(mktemp -d)
terminal_state=
cleanup() {
  [ -z "$terminal_state" ] || stty "$terminal_state" </dev/tty
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

download() {
  if command -v curl >/dev/null 2>&1; then
    curl --fail --silent --show-error --proto '=https' --max-time 180 "$1" -o "$2"
  else
    wget --quiet --https-only --max-redirect=0 --timeout=35 "$1" -O "$2"
  fi
}
if [ "$format" = deb ]; then
  apt-get update
  apt-get install -y ca-certificates curl openssl
  if [ ! -x /usr/bin/docker ] || ! docker compose version >/dev/null 2>&1; then
    install -d -m 0755 /etc/apt/keyrings
    download 'https://download.docker.com/linux/debian/gpg' "$work/docker.asc"
    install -m 0644 "$work/docker.asc" /etc/apt/keyrings/platfolio-docker.asc
    printf '%s\n' "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/platfolio-docker.asc] https://download.docker.com/linux/debian $VERSION_CODENAME stable" \
      >/etc/apt/sources.list.d/platfolio-docker.list
    apt-get update
    apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  fi
else
  dnf install -y ca-certificates curl openssl
  if [ ! -x /usr/bin/docker ] || ! docker compose version >/dev/null 2>&1; then
    dnf install -y dnf-plugins-core
    dnf config-manager --add-repo 'https://download.docker.com/linux/rhel/docker-ce.repo'
    dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  fi
fi

package="platfolio-server-runner-$architecture.$format"
download "$release_origin/$package" "$work/$package"
download "$release_origin/$package.sig" "$work/$package.sig"
{
  printf '\060\052\060\005\006\003\053\145\160\003\041\000'
  printf '%s=' "$release_key" | tr '_-' '/+' | base64 -d
} > "$work/release.der"
openssl pkeyutl -verify -pubin -keyform DER -inkey "$work/release.der" -rawin -in "$work/$package" -sigfile "$work/$package.sig"
previous_version=$(/usr/bin/platfolio-server-runner --version 2>/dev/null || :)
if [ "$format" = deb ]; then dpkg -i "$work/$package"; else rpm -U --replacepkgs "$work/$package"; fi

systemctl enable --now docker.service
set -- configure --hub "$hub_origin" --api "$hub_api" --team "$team" --domain "$domain" --listen-address "$listen_address" --owner "$owner" \
  --job-key "$job_key" --release-key "$release_key"
if [ "$tls" = cloudflare ]; then
  printf '%s\n' 'Requesting the wildcard certificate through Cloudflare DNS-01.'
  /usr/bin/platfolio-server-runner "$@" --cloudflare-credentials "$cloudflare_credentials" --agree-acme-terms
else
  /usr/bin/platfolio-server-runner "$@" --certificate "$certificate" --certificate-key "$certificate_key"
fi
if [ "$previous_version" = "$(/usr/bin/platfolio-server-runner --version)" ]; then
  systemctl reload-or-restart platfolio-server-engine.service
else
  systemctl restart platfolio-server-engine.service
fi
for retry in 1 2 3 4 5 6 7 8 9 10; do
  [ ! -S /run/platfolio-server-engine/control.sock ] || break
  sleep 1
done
[ -S /run/platfolio-server-engine/control.sock ] || { echo 'Check the engine service and HTTPS ingress configuration.' >&2; exit 1; }
if ! test -f /var/lib/platfolio-server-runner/identity.json || ! systemctl is-active --quiet platfolio-server-runner.service; then
  if [ "$unattended" = no ]; then
    printf 'Team setup code: ' >/dev/tty
    terminal_state=$(stty -g </dev/tty)
    stty -echo </dev/tty
    IFS= read -r code </dev/tty
    stty "$terminal_state" </dev/tty
    terminal_state=
    printf '\n' >/dev/tty
  fi
  printf '%s\n' "$code" | runuser -u platfolio-runner -- /usr/bin/platfolio-server-runner enroll
  unset code
fi
systemctl enable --now platfolio-server-runner.service
if [ "$tls" = cloudflare ]; then
  systemctl enable --now platfolio-server-certificate.timer
elif systemctl is-enabled --quiet platfolio-server-certificate.timer; then
  systemctl disable --now platfolio-server-certificate.timer
fi
runuser -u platfolio-runner -- /usr/bin/platfolio-server-runner doctor
