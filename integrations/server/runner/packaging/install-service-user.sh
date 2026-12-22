#!/bin/sh
set -eu
getent group platfolio-runner-observer >/dev/null || groupadd --system platfolio-runner-observer
getent group platfolio-runner >/dev/null || groupadd --system platfolio-runner
getent passwd platfolio-runner >/dev/null || useradd --system --gid platfolio-runner   --home-dir /var/lib/platfolio-server-runner --shell /sbin/nologin platfolio-runner
install -d -m 0700 -o platfolio-runner -g platfolio-runner /var/lib/platfolio-server-runner
install -d -m 0755 /etc/platfolio-server-runner
if test -d /run/systemd/system; then
  if test -f /etc/platfolio-server-runner/staging-artifact-reader.json; then
    /usr/bin/platfolio-server-runner retain-staging-updater
  fi
  systemctl daemon-reload
fi
