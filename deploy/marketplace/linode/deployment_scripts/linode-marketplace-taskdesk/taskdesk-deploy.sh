#!/bin/bash
set -e
# STACKSCRIPT_ID: (Akamai fills this in when it publishes the StackScript)

# enable logging
exec > >(tee /dev/ttyS0 /var/log/stackscript.log) 2>&1

# cleanup will always happen. If DEBUG is passed and is anything
# other than NO, it will always trigger cleanup. This is useful for
# ci testing and passing vars to the instance.

#DEBUG="NO"
if [[ -n ${DEBUG} ]]; then
  if [ "${DEBUG}" == "NO" ]; then
    trap cleanup EXIT
  fi
else
  trap cleanup EXIT
fi

## Taskdesk settings
#<UDF name="mesh_host" label="Your own domain for the Taskdesk network (optional; an A record that points to this Linode). Leave empty to use <ip>.sslip.io" default="" example="taskdesk.example.com">

#GH_USER=""
#BRANCH=""
# git user and branch
if [[ -n ${GH_USER} && -n ${BRANCH} ]]; then
        echo "[info] git user and branch set.."
        export GIT_REPO="https://github.com/${GH_USER}/marketplace-apps.git"

else
        export GH_USER="akamai-compute-marketplace"
        export BRANCH="main"
        export GIT_REPO="https://github.com/${GH_USER}/marketplace-apps.git"
fi

export WORK_DIR="/tmp/marketplace-apps"
export MARKETPLACE_APP="apps/linode-marketplace-taskdesk"

function cleanup {
  if [ -d "${WORK_DIR}" ]; then
    rm -rf "${WORK_DIR}"
  fi
}

function udf {
  local group_vars="${WORK_DIR}/${MARKETPLACE_APP}/group_vars/linode/vars"
  sed 's/  //g' <<EOF > ${group_vars}
  # the Taskdesk network's public name (empty: <ip>.sslip.io)
  mesh_host: "${MESH_HOST:-}"
  default_dns: $(hostname -I | awk '{print $1}'| tr '.' '-' | awk '{print $1 ".ip.linodeusercontent.com"}')

EOF
}

function run {
  # install dependencies
  apt-get update
  apt-get install -y git python3 python3-pip

  # clone repo and set up ansible environment
  git -C /tmp clone --recurse-submodules -b "${BRANCH}" "${GIT_REPO}"

  # set up python virtual environment
  cd ${WORK_DIR}/${MARKETPLACE_APP}
  apt install python3-venv -y
  python3 -m venv env
  # shellcheck source=/dev/null
  source env/bin/activate
  pip install pip --upgrade
  pip install -r requirements.txt
  ansible-galaxy install -r collections.yml

  # populate group_vars
  udf
  # run playbooks
  ansible-playbook -v provision.yml && ansible-playbook -v site.yml
}

function installation_complete {
  echo "Installation Complete"
}

# main
run
installation_complete
