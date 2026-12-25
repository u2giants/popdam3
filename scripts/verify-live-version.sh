#!/usr/bin/env bash
# Read the running version from the live site and compare it with the merged
# commit. The deploy workflow runs this after Coolify deploys; a mismatch fails
# the run and names both values. The known version path serves
# {"git_sha":"<sha>"} (baked into the build as dist/version.json).
#
# Usage:
#   verify-live-version.sh --url https://dam.designflow.app/version.json \
#       --expected "$GITHUB_SHA" [--mode json] [--attempts 60] [--interval 10] \
#       [--require text_model]...
#
# Each --require names a JSON field that must also hold a non-empty string.
#
# Exit 0 when the live version matches --expected (exact, or a prefix of at
# least 7 characters on either side) and every required field is present.
# Exit 1 on mismatch, missing field or unreachable URL.
set -euo pipefail

url=""
expected=""
mode="json"
attempts=60
interval=10
required=()

while [ $# -gt 0 ]; do
  case "$1" in
    --url) url="${2:?--url needs a value}"; shift 2 ;;
    --expected) expected="${2:?--expected needs a value}"; shift 2 ;;
    --mode) mode="${2:?--mode needs a value}"; shift 2 ;;
    --attempts) attempts="${2:?--attempts needs a value}"; shift 2 ;;
    --require)
      [[ "${2:?--require needs a value}" =~ ^[A-Za-z0-9_]+$ ]] || { echo "bad --require name: $2" >&2; exit 2; }
      required+=("$2")
      shift 2
      ;;
    --interval) interval="${2:?--interval needs a value}"; shift 2 ;;
    *)
      echo "unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

if [ -z "$url" ] || [ -z "$expected" ]; then
  echo "usage: verify-live-version.sh --url <version-url> --expected <sha> [--mode json] [--attempts N] [--interval S]" >&2
  exit 2
fi

if [ "$mode" != "json" ]; then
  echo "unsupported --mode '$mode' (only 'json' is supported)" >&2
  exit 2
fi

# Match on exact equality, or when one side is a prefix of the other and at
# least 7 characters (builds that bake a short commit hash).
sha_matches() {
  live="$1"
  want="$2"
  [ -n "$live" ] || return 1
  if [ "$live" = "$want" ]; then
    return 0
  fi
  case "$want" in
    "$live"*) [ "${#live}" -ge 7 ] && return 0 ;;
  esac
  case "$live" in
    "$want"*) [ "${#want}" -ge 7 ] && return 0 ;;
  esac
  return 1
}

extract_git_sha() {
  sed -n 's/.*"git_sha"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}

# Print the required fields the body lacks.
missing_fields() {
  for field in ${required[@]+"${required[@]}"}; do
    printf '%s' "$1" | grep -Eq "\"${field}\"[[:space:]]*:[[:space:]]*\"[^\"]+\"" || printf '%s ' "$field"
  done
}

fetch_body() {
  # Cache-bust only real HTTP(S) URLs; file:// fixtures are read as-is.
  case "$1" in
    http://* | https://*)
      curl -fsSL --max-time 15 -H 'Cache-Control: no-cache' "${1}?_v=${expected}-${2}" 2>/dev/null || true
      ;;
    *)
      curl -fsSL --max-time 15 "$1" 2>/dev/null || true
      ;;
  esac
}

live=""
missing=""
attempt=1
while [ "$attempt" -le "$attempts" ]; do
  body="$(fetch_body "$url" "$attempt")"
  live="$(printf '%s' "$body" | extract_git_sha)"
  missing="$(missing_fields "$body")"
  if [ -n "$live" ] && sha_matches "$live" "$expected" && [ -n "$missing" ]; then
    echo "${url} serves ${expected} without: ${missing}(${attempt}/${attempts})"
  elif [ -n "$live" ] && sha_matches "$live" "$expected"; then
    echo "live version read: ${live} (from ${url})"
    echo "expected merged commit: ${expected}"
    echo "live version matches merged commit ${expected}"
    exit 0
  elif [ -n "$live" ]; then
    echo "waiting for ${url} to serve ${expected}; live version read: ${live} (${attempt}/${attempts})"
  else
    echo "waiting for ${url} to expose a readable git_sha (${attempt}/${attempts})"
  fi
  if [ "$attempt" -lt "$attempts" ]; then
    sleep "$interval"
  fi
  attempt=$((attempt + 1))
done

echo "live version read: ${live:-<none>} (from ${url})" >&2
echo "expected merged commit: ${expected}" >&2
if [ -n "$live" ] && sha_matches "$live" "$expected"; then
  echo "LIVE VERSION INCOMPLETE: ${url} serves the merged commit without: ${missing}" >&2
  exit 1
fi
echo "LIVE VERSION MISMATCH: production is not serving the merged commit ${expected}" >&2
exit 1
