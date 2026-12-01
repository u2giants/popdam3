#!/usr/bin/env bash
set -euo pipefail

# Start the empty ephemeral contract-test database from public.ecr.aws. When
# ECR's anonymous data limit refuses a Supabase image pull (seen for postgres
# and, 2026-11-29, for realtime), pull the same image from GHCR, tag it with
# the ECR name the CLI wants, and start again. Postgres is pinned by digest;
# other images are matched by the same tag. At most one recovery per image.
postgres=public.ecr.aws/supabase/postgres:17.6.1.132
postgres_alternate=ghcr.io/supabase/postgres@sha256:9d50688a826cf1455a0e91013160171de73b4d31df1509014e73463fb276a84d
export SUPABASE_INTERNAL_IMAGE_REGISTRY=public.ecr.aws
log="$RUNNER_TEMP/db-start.log"
: > "$log"
quota='failed to pull docker image: Error response from daemon: error from registry: Data limit exceeded'
debug='Try rerunning the command with --debug to troubleshoot the error.'
recovered=" "

for attempt in 1 2 3 4 5; do
  attempt_log="$RUNNER_TEMP/db-start-$attempt.log"
  if timeout -k 10s 5m supabase db start 2>&1 | tee "$attempt_log"; then
    cat "$attempt_log" >> "$log"
    exit 0
  fi
  cat "$attempt_log" >> "$log"

  # Only an ECR data-limit denial of a Supabase image qualifies.
  (( attempt < 5 )) || exit 1
  # Bind the terminal denial to its retry. Ignore only CLI housekeeping;
  # unrelated output breaks the association, including after the denial.
  primary="$(awk -v quota="$quota" -v debug="$debug" '
    /^Stopping containers\.\.\.$/ || /^WARNING: .*renam/ { next }
    /^Retrying after 8s: public\.ecr\.aws\/supabase\/[a-z0-9._-]+:[A-Za-z0-9._-]+$/ {
      image = $NF
      denied = 0
      next
    }
    $0 == quota && image != "" { denied = 1; next }
    $0 == debug && denied == 1 { denied = 2; next }
    { image = ""; denied = 0 }
    END { if (denied == 2) print image }
  ' "$attempt_log")"
  [[ -n "$primary" ]] || exit 1
  [[ "$recovered" != *" $primary "* ]] || exit 1
  if [[ "$primary" == "$postgres" ]]; then
    alternate="$postgres_alternate"
  else
    alternate="ghcr.io/supabase/${primary#public.ecr.aws/supabase/}"
  fi

  echo "ECR denied $primary. Pulling the equivalent image $alternate from GHCR."
  timeout -k 10s 5m docker pull --platform linux/amd64 "$alternate"
  if [[ "$alternate" == *@sha256:* ]]; then
    timeout -k 5s 30s docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$alternate" |
      grep -Fxq "$alternate"
  else
    timeout -k 5s 30s docker image inspect --format '{{range .RepoTags}}{{println .}}{{end}}' "$alternate" |
      grep -Fxq "$alternate"
  fi
  test "$(timeout -k 5s 30s docker image inspect --format '{{.Os}}/{{.Architecture}}' "$alternate")" = linux/amd64
  image_id="$(timeout -k 5s 30s docker image inspect --format '{{.Id}}' "$alternate")"
  test -n "$image_id"
  timeout -k 5s 30s docker image tag "$alternate" "$primary"
  test "$(timeout -k 5s 30s docker image inspect --format '{{.Id}}' "$primary")" = "$image_id"
  recovered+="$primary "
done
exit 1
