#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../.."
version=${1:?Set the runner version}
output=${2:?Set the output directory}
architecture=${3:?Use x86_64 or arm64}
format=${4:?Use deb or rpm}

case "$version" in *[!0-9.]*|'') exit 2;; esac
case "$architecture" in
  x86_64) bun_target=bun-linux-x64-baseline; debarch=amd64; rpmarch=x86_64 ;;
  arm64) bun_target=bun-linux-arm64; debarch=arm64; rpmarch=aarch64 ;;
  *) exit 2 ;;
esac
if [ -z "${RUNNER_BINARY:-}" ]; then
  bun_bin=${BUN_BIN:-bun}
  bun_version=$("$bun_bin" --version)
  if [ "$bun_version" != 1.5.0 ]; then
    printf 'Server native packages require Bun 1.5.0 (found %s).\n' "$bun_version" >&2
    exit 1
  fi
fi
mkdir -p "$output"
output=$(cd "$output" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root="$work/root"
install -d "$root/usr/bin" "$root/usr/lib/systemd/system" "$root/usr/share/platfolio-server-runner"
if [ -n "${RUNNER_BINARY:-}" ]; then
  install -m 0755 "$RUNNER_BINARY" "$root/usr/bin/platfolio-server-runner"
else
  "$bun_bin" build integrations/server/src/runner/main.ts --compile --target="$bun_target" \
  --define "PLATFOLIO_RUNNER_BUILD_VERSION=\"$version\"" --outfile "$root/usr/bin/platfolio-server-runner"
fi
install -m 0755 integrations/server/runner/packaging/platfolio-cli.sh "$root/usr/bin/platfolio"
install -m 0644 integrations/server/runner/packaging/*.service integrations/server/runner/packaging/*.timer "$root/usr/lib/systemd/system/"
install -m 0644 design/openapi.yaml "$root/usr/share/platfolio-server-runner/openapi.yaml"
case "$architecture" in
  x86_64) gh_arch=amd64; gh_checksum=3ff57ee1d323cf8ccb836f8fa4e59b9490aec0ebf596478e90f2ddd796bbb270 ;;
  arm64) gh_arch=arm64; gh_checksum=2aa49071b5cc4665ae6f3af7d513f874fa9a648daf0aa4107f0630444ffbca1f ;;
esac
gh_version=2.107.0
gh_asset="gh_${gh_version}_linux_${gh_arch}"
gh_archive="${WORKSPACE_VERIFIER_ARCHIVE:-$work/$gh_asset.tar.gz}"
if [ -z "${WORKSPACE_VERIFIER_ARCHIVE:-}" ]; then
  curl --fail --silent --show-error --location --proto '=https' --max-time 180 \
    --output "$gh_archive" "https://github.com/cli/cli/releases/download/v$gh_version/$gh_asset.tar.gz"
fi
printf '%s  %s\n' "$gh_checksum" "$gh_archive" | sha256sum -c --status
install -d "$root/usr/libexec/platfolio-server-runner"
{
  printf '%s\n' '#!/bin/sh'
  cat integrations/server/runner/packaging/package-family.sh integrations/server/runner/packaging/install-vrrp-tools.sh
} > "$root/usr/libexec/platfolio-server-runner/install-vrrp-tools"
chmod 0755 "$root/usr/libexec/platfolio-server-runner/install-vrrp-tools"
tar -xOzf "$gh_archive" "$gh_asset/bin/gh" > "$root/usr/libexec/platfolio-server-runner/gh"
chmod 0755 "$root/usr/libexec/platfolio-server-runner/gh"
tar -xOzf "$gh_archive" "$gh_asset/LICENSE" > "$root/usr/share/platfolio-server-runner/github-cli-LICENSE"
install -m 0644 integrations/server/runner/packaging/workspace-trusted-root.jsonl \
  "$root/usr/share/platfolio-server-runner/workspace-trusted-root.jsonl"
printf '%s\n' "$format" > "$root/usr/share/platfolio-server-runner/package-format"

case "$format" in
  deb)
    install -d "$root/DEBIAN"
    cat > "$root/DEBIAN/control" <<METADATA
Package: platfolio-server-runner
Version: $version
Section: admin
Priority: optional
Architecture: $debarch
Maintainer: Platfolio maintainers
Depends: systemd, ca-certificates, passwd
Description: Platfolio private Server runner and local execution broker
METADATA
    install -m 0755 integrations/server/runner/packaging/install-service-user.sh "$root/DEBIAN/postinst"
    dpkg-deb --root-owner-group --build "$root" "$output/platfolio-server-runner-$architecture.deb"
    ;;
  rpm)
    install -d "$work/rpm/BUILD" "$work/rpm/RPMS" "$work/rpm/SOURCES" "$work/rpm/SPECS" "$work/rpm/SRPMS"
    (
      echo 'Name: platfolio-server-runner'
      echo "Version: $version"
      echo 'Release: 1'
      echo 'Summary: Platfolio private Server runner and local execution broker'
      echo 'License: Apache-2.0'
      echo 'Requires: systemd, ca-certificates, /usr/sbin/useradd'
      echo 'AutoReqProv: no'
      echo
      echo '%description'
      echo 'Deploy Platfolio on a private Linux server with an outbound runner.'
      echo
      echo '%install'
      printf 'cp -a %s/. %%{buildroot}/\n' "$root"
      echo '%post'
      tail -n +2 integrations/server/runner/packaging/install-service-user.sh
      echo '%files'
      echo '/usr/bin/platfolio-server-runner'
      echo '/usr/bin/platfolio'
      echo '/usr/lib/systemd/system/platfolio-server-runner.service'
      echo '/usr/lib/systemd/system/platfolio-server-runner-enrollment.service'
      echo '/usr/lib/systemd/system/platfolio-server-runner-discovery.service'
      echo '/usr/lib/systemd/system/platfolio-server-runner-discovery.timer'
      echo '/usr/lib/systemd/system/platfolio-server-fabric-preflight.service'
      echo '/usr/lib/systemd/system/platfolio-server-fabric-preflight.timer'
      echo '/usr/lib/systemd/system/platfolio-server-engine.service'
      echo '/usr/lib/systemd/system/platfolio-server-gateway.service'
      echo '/usr/lib/systemd/system/platfolio-server-updater.service'
      echo '/usr/lib/systemd/system/platfolio-server-updater.timer'
      echo '/usr/lib/systemd/system/platfolio-server-vrrp-dependencies.service'
      echo '/usr/share/platfolio-server-runner/openapi.yaml'
      echo '/usr/share/platfolio-server-runner/package-format'
      echo '/usr/share/platfolio-server-runner/workspace-trusted-root.jsonl'
      echo '/usr/share/platfolio-server-runner/github-cli-LICENSE'
      echo '/usr/libexec/platfolio-server-runner/gh'
      echo '/usr/libexec/platfolio-server-runner/install-vrrp-tools'
    ) > "$work/rpm/SPECS/runner.spec"
    rpmbuild --define "_topdir $work/rpm" --define '__os_install_post %{nil}' --target "$rpmarch" -bb "$work/rpm/SPECS/runner.spec"
    install -m 0644 "$work"/rpm/RPMS/"$rpmarch"/*.rpm "$output/platfolio-server-runner-$architecture.rpm"
    ;;
  *) exit 2 ;;
esac
