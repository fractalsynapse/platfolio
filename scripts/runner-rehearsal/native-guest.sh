#!/bin/sh
set -eu

exec >/tmp/platfolio-runner-rehearsal.log 2>&1
finish() {
  result=$?
  printf 'PLATFOLIO_RUNNER_VM_RESULT=%s\n' "$result"
  cat /tmp/platfolio-runner-rehearsal.log >/dev/ttyS0
  systemctl --no-block poweroff
}
trap finish EXIT
printf '\n%s\n' PLATFOLIO_RUNNER_VM_BEGIN
cd /mnt/rehearsal
previous_version=$(sed -n '1p' versions)
candidate_version=$(sed -n '2p' versions)
grep -qm1 -w sse4_2 /proc/cpuinfo
if grep -qm1 -w avx2 /proc/cpuinfo; then
  echo 'The guest unexpectedly sees AVX2.'
  exit 1
fi
echo 'Guest CPU exposes SSE4.2 and no AVX2.'
dpkg --install ./previous.deb
test "$(platfolio-server-runner --version)" = "platfolio-server-runner $previous_version"
dpkg --install ./candidate.deb
test "$(platfolio-server-runner --version)" = "platfolio-server-runner $candidate_version"
test "$(platfolio --version)" = "platfolio $candidate_version"

for unit in platfolio-server-engine.service platfolio-server-runner-enrollment.service platfolio-server-updater.timer; do
  test "$(systemctl show -p LoadState --value "$unit")" = loaded
done
status=0
platfolio runner doctor --json >/tmp/doctor.json || status=$?
test "$status" = 4
python3 - "$candidate_version" <<'PY'
import json
import sys

with open("/tmp/doctor.json") as report:
    result = json.load(report)
assert result["code"] == "diagnostics_unavailable", result
assert result["result"]["runnerVersion"] == sys.argv[1], result
print("The installed CLI reported the expected diagnostic for an unenrolled guest.")
PY
sha256sum ./candidate.deb

dpkg --install ./previous.deb
test "$(platfolio-server-runner --version)" = "platfolio-server-runner $previous_version"
test "$(platfolio --version)" = "platfolio $previous_version"
echo 'The previous native runner and CLI were restored from the retained package.'
