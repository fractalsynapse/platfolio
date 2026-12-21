#!/bin/sh
set -eu

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo 'Usage: pnpm run runner:rehearse:native SYSTEMD_CLOUD_IMAGE.qcow2 PREVIOUS.deb [CANDIDATE.deb]' >&2
  exit 2
fi

base=$(realpath -e -- "$1")
previous=$(realpath -e -- "$2")
candidate=${3:+$(realpath -e -- "$3")}
for tool in qemu-system-x86_64 qemu-img xorriso dpkg dpkg-deb timeout; do
  command -v "$tool" >/dev/null || { echo "Required command: $tool" >&2; exit 2; }
done
if [ ! -r /dev/kvm ] || [ ! -w /dev/kvm ]; then
  echo 'The native rehearsal requires access to /dev/kvm on an x86-64 Linux host.' >&2
  exit 2
fi

cd "$(dirname "$0")/../.."
scratch=$(mktemp -d /tmp/platfolio-runner-vm.XXXXXXXX)
trap 'rm -rf -- "$scratch"' EXIT
if [ -z "$candidate" ]; then
  echo 'Building the current working tree as a local 0.99.0 candidate.'
  # Always build from source, even if the release tooling has a prebuilt binary set.
  RUNNER_BINARY= sh integrations/server/runner/packaging/build.sh 0.99.0 "$scratch" x86_64 deb
  candidate="$scratch/platfolio-server-runner-x86_64.deb"
fi
for artifact in "$previous" "$candidate"; do
  if [ "$(dpkg-deb -f "$artifact" Package)" != platfolio-server-runner ] ||
     [ "$(dpkg-deb -f "$artifact" Architecture)" != amd64 ]; then
    echo 'Supply amd64 platfolio-server-runner DEBs.' >&2
    exit 2
  fi
done
previous_version=$(dpkg-deb -f "$previous" Version)
candidate_version=$(dpkg-deb -f "$candidate" Version)
if ! dpkg --compare-versions "$candidate_version" gt "$previous_version"; then
  echo 'The candidate version must be newer than the previous version.' >&2
  exit 2
fi

mkdir "$scratch/seed"
cp -- "$previous" "$scratch/seed/previous.deb"
cp -- "$candidate" "$scratch/seed/candidate.deb"
printf '%s\n%s\n' "$previous_version" "$candidate_version" > "$scratch/seed/versions"
printf '%s\n' 'instance-id: platfolio-runner-native-rehearsal' > "$scratch/seed/meta-data"
cp scripts/runner-rehearsal/native-guest.sh "$scratch/seed/check.sh"
cat > "$scratch/seed/user-data" <<'CLOUD'
#cloud-config
disable_root: true
ssh_pwauth: false
growpart:
  mode: auto
  devices: ['/']
resize_rootfs: true
runcmd:
  - [sh, -ec, 'mkdir -p /mnt/rehearsal && mount -o ro LABEL=cidata /mnt/rehearsal && sh /mnt/rehearsal/check.sh']
CLOUD
cat > "$scratch/seed/network-config" <<'NETWORK'
version: 2
ethernets:
  rehearsal:
    match:
      macaddress: "52:54:00:47:55:01"
    dhcp4: true
    optional: true
NETWORK

qemu-img create -q -f qcow2 -F qcow2 -b "$base" "$scratch/guest.qcow2"
qemu-img resize -q "$scratch/guest.qcow2" +8G
xorriso -as mkisofs -quiet -V cidata -J -r -o "$scratch/seed.iso" "$scratch/seed"
echo "Testing $previous_version → $candidate_version with the Ivy Bridge CPU model."
set +e
timeout --kill-after=15s 300s qemu-system-x86_64 -machine accel=kvm -cpu IvyBridge -m 3072 -smp 2 \
  -display none -serial stdio -monitor none -no-reboot -nic user,model=virtio-net-pci,restrict=on,mac=52:54:00:47:55:01 \
  -drive "file=$scratch/guest.qcow2,if=virtio,format=qcow2" -cdrom "$scratch/seed.iso" > "$scratch/serial.log" 2>&1
status=$?
set -e
# Guest logs are buffered until shutdown so QEMU boot messages don't hide the result.
if [ "$status" -ne 0 ] || ! grep -q '^PLATFOLIO_RUNNER_VM_RESULT=0[[:space:]]*$' "$scratch/serial.log"; then
  tail -n 100 "$scratch/serial.log" >&2
  echo "Native runner rehearsal failed (QEMU exit $status)." >&2
  exit 1
fi
awk '/PLATFOLIO_RUNNER_VM_BEGIN/ { reporting = 1; next }
  reporting { print }
  /^PLATFOLIO_RUNNER_VM_RESULT=/ { exit }' "$scratch/serial.log"
