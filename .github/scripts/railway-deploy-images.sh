#!/usr/bin/env bash
# Points api, worker and web in one Railway environment at image digests (env API, WORKER, WEB),
# then waits until each new deployment is SUCCESS. Any FAILED, CRASHED or timeout fails the job,
# and production is never reached from a failed staging step (the workflow stops).
set -euo pipefail
env_name="$1"
declare -A ref=([api]="$API" [worker]="$WORKER" [web]="$WEB")
declare -A before
latest() { railway deployment list -p "$PROJECT" --service "$1" --environment "$env_name" --json | jq -r ".[0].$2"; }
for pair in $SERVICES; do
  name="${pair%%=*}"; id="${pair#*=}"
  before[$name]=$(latest "$id" id)
  railway environment edit -p "$PROJECT" -e "$env_name" --service-config "$id" source.image "${ref[$name]}" \
    -m "S5: deploy checked image ${ref[$name]##*@} ($GITHUB_SHA)" --json
done
deadline=$(( $(date +%s) + 1500 ))
for pair in $SERVICES; do
  name="${pair%%=*}"; id="${pair#*=}"
  while :; do
    # Only a deployment newer than the one before the edit counts.
    if [ "$(latest "$id" id)" = "${before[$name]}" ]; then st=WAITING_FOR_NEW; else st=$(latest "$id" status); fi
    echo "$env_name $name: $st"
    case "$st" in
      SUCCESS) break ;;
      FAILED|CRASHED|REMOVED) echo "$env_name $name deploy $st"; exit 1 ;;
    esac
    [ "$(date +%s)" -lt "$deadline" ] || { echo "$env_name $name: timed out"; exit 1; }
    sleep 15
  done
done
echo "$env_name: api, worker and web are on the checked images"
