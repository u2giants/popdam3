#!/usr/bin/env bash
# Stops a push run of deploy-supabase.yml from releasing older server functions
# over newer ones (#2189). Writes superseded=true|false to GITHUB_OUTPUT.
# Manual runs are never superseded, so a rollback stays possible.
set -euo pipefail

superseded=false
if [[ "${GITHUB_EVENT_NAME:?}" == push ]]; then
  # No --depth here: it would cut the history that the types commit rebases on.
  git fetch --quiet origin main
  status=0
  git diff --quiet HEAD FETCH_HEAD -- supabase/functions/ || status=$?
  case "$status" in
    0) ;;
    1)
      superseded=true
      echo "::notice::Not released: main has newer server functions, and the run for that commit releases them."
      ;;
    *) exit "$status" ;;
  esac
fi
echo "superseded=$superseded" >> "${GITHUB_OUTPUT:?}"
