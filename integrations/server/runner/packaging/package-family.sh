# The wire platforms use the existing debian-* and rhel-* package family names.
select_runner_package() {
  ID= ID_LIKE= VERSION_CODENAME= UBUNTU_CODENAME=
  if [ -r /etc/os-release ]; then . /etc/os-release
  elif [ -r /usr/lib/os-release ]; then . /usr/lib/os-release; fi
  if command -v dpkg >/dev/null 2>&1 && command -v rpm >/dev/null 2>&1; then
    case " $ID $ID_LIKE " in
      *' debian '*|*' ubuntu '*) format=deb ;;
      *' rhel '*|*' fedora '*|*' centos '*|*' suse '*|*' opensuse '*|*' opensuse-leap '*|*' opensuse-tumbleweed '*) format=rpm ;;
      *)
        if dpkg-query -W -f='${db:Status-Status}' dpkg 2>/dev/null | grep -qx installed && ! rpm -q rpm >/dev/null 2>&1; then
          format=deb
        elif rpm -q rpm >/dev/null 2>&1 && ! dpkg-query -W -f='${db:Status-Status}' dpkg 2>/dev/null | grep -qx installed; then
          format=rpm
        else
          printf '%s\n' 'Could not identify the native DEB or RPM package manager on this host.' >&2
          return 2
        fi
        ;;
    esac
  elif command -v dpkg >/dev/null 2>&1; then format=deb
  elif command -v rpm >/dev/null 2>&1; then format=rpm
  else
    printf '%s\n' 'Use a Linux host with a native DEB or RPM package manager.' >&2
    return 2
  fi
  case "$format" in deb) family=debian ;; rpm) family=rhel ;; esac
  case "$(uname -m)" in
    x86_64) architecture=x86_64 ;;
    aarch64|arm64) architecture=arm64 ;;
    *) printf '%s\n' 'This architecture has no Server runner package.' >&2; return 2 ;;
  esac
}

install_runner_prerequisites() {
  case "$format" in
    deb)
      apt-get update
      apt-get install -y --no-remove ca-certificates curl openssl
      ;;
    rpm)
      if command -v dnf >/dev/null 2>&1; then dnf install -y ca-certificates curl openssl
      elif command -v yum >/dev/null 2>&1; then yum install -y ca-certificates curl openssl
      elif command -v zypper >/dev/null 2>&1; then zypper --non-interactive install ca-certificates curl openssl
      else command -v curl >/dev/null 2>&1 && command -v openssl >/dev/null 2>&1; fi
      ;;
  esac
}

install_runner_package() {
  case "$format" in
    deb)
      if command -v apt-get >/dev/null 2>&1; then apt-get install -y --no-remove "$1"
      else dpkg -i "$1"; fi
      ;;
    rpm) rpm -U --replacepkgs "$1" ;;
  esac
}

apt_has_package() {
  apt-cache policy "$1" | awk '$1 == "Candidate:" && $2 != "(none)" { available=1 } END { exit !available }'
}

install_deb_docker() {
  command -v apt-get >/dev/null 2>&1 || return 1
  apt-get update || return 1
  if apt_has_package docker-compose-v2 && apt_has_package docker.io; then
    apt-get install -y --no-remove docker.io docker-compose-v2
  elif apt_has_package docker.io && apt-cache policy docker-compose |
    awk '$1 == "Candidate:" && $2 ~ /^([0-9]+:)?([2-9]|[1-9][0-9]+)\./ { modern=1 } END { exit !modern }'; then
    apt-get install -y --no-remove docker.io docker-compose
  elif apt_has_package docker-ce && apt_has_package docker-compose-plugin; then
    apt-get install -y --no-remove docker-ce docker-ce-cli containerd.io docker-compose-plugin
  else
    case "$ID" in
      debian) docker_family=debian; codename=$VERSION_CODENAME ;;
      ubuntu) docker_family=ubuntu; codename=${UBUNTU_CODENAME:-$VERSION_CODENAME} ;;
      *) return 1 ;;
    esac
    case "$codename" in ''|*[!a-z0-9-]*) return 1 ;; esac
    install -d -m 0755 /etc/apt/keyrings &&
      download "https://download.docker.com/linux/$docker_family/gpg" "$work/docker.asc" &&
      install -m 0644 "$work/docker.asc" /etc/apt/keyrings/platfolio-docker.asc &&
      printf '%s\n' "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/platfolio-docker.asc] https://download.docker.com/linux/$docker_family $codename stable" \
        >/etc/apt/sources.list.d/platfolio-docker.list &&
      apt-get update &&
      apt-get install -y --no-remove docker-ce docker-ce-cli containerd.io docker-compose-plugin
  fi
}

install_rpm_docker() {
  if command -v zypper >/dev/null 2>&1; then
    zypper --non-interactive install docker docker-compose
  elif command -v dnf >/dev/null 2>&1; then
    if dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin; then return; fi
    if dnf install -y moby-engine docker-compose; then return; fi
    # Retain the official Docker repository bootstrap on RHEL when its repositories lack Docker.
    [ "$ID" = rhel ] &&
      dnf install -y dnf-plugins-core &&
      dnf config-manager --add-repo 'https://download.docker.com/linux/rhel/docker-ce.repo' &&
      dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  elif command -v yum >/dev/null 2>&1; then
    yum install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  else
    return 1
  fi
}

ensure_runner_docker() {
  if docker compose version >/dev/null 2>&1; then return; fi
  if case "$format" in
    deb) install_deb_docker ;;
    rpm) install_rpm_docker ;;
  esac && docker compose version >/dev/null 2>&1; then return; fi
  printf '%s\n' 'Install Docker Engine and the Docker Compose plugin from repositories supported by this host, then run the installer again.' >&2
  return 2
}
