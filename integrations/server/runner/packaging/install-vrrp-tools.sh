#!/bin/sh
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

select_runner_package
case "$format" in
  deb)
    apt-get update
    apt-get install -y --no-remove keepalived iproute2 iputils-arping ndisc6 nftables
    ;;
  rpm)
    if command -v dnf >/dev/null 2>&1; then dnf install -y keepalived iproute iputils nftables
    elif command -v yum >/dev/null 2>&1; then yum install -y keepalived iproute iputils nftables
    elif command -v zypper >/dev/null 2>&1; then zypper --non-interactive install keepalived iproute2 iputils ndisc6 nftables
    else exit 1
    fi
    ;;
esac
