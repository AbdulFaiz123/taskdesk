#!/bin/bash

# custom env variables from cli
if [[ -n ${INSTANCE_ENV} ]]; then
  read -r -a custom_vars <<<"${INSTANCE_ENV}"
  var_count=${#custom_vars[@]}
  count=0
  while [ "${count}" -lt "${var_count}" ]; do
    export "${custom_vars[count]}"
  count=$((count + 1))
  done
fi

# UDF Variables

declare -A UDF_VARS

if [[ -n "${MESH_HOST}" ]]; then
        UDF_VARS["MESH_HOST"]="${MESH_HOST}"
else
        UDF_VARS["MESH_HOST"]="" # default: <ip>.sslip.io
fi

set_vars() {
  for key in "${!UDF_VARS[@]}"; do
    export "${key}"="${UDF_VARS[$key]}"
  done
}

# main
set_vars
