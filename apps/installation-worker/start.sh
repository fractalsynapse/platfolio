#!/bin/sh
set -eu

# Prepare the mounted state directory, then hand PID 1 to the unprivileged worker.
if [ "$(id -u)" -eq 0 ]; then
  chown node:node /launch-state
  export HOME=/home/node USER=node LOGNAME=node SHELL=/bin/sh
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs node /app/apps/installation-worker/src/index.ts
fi
exec node /app/apps/installation-worker/src/index.ts
