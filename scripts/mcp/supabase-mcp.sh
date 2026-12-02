#!/usr/bin/env bash
# Launch the Supabase MCP server with SUPABASE_ACCESS_TOKEN injected into the
# child env only. Desktop Code sessions spawn MCP servers without the .bashrc
# token export, so resolve it here. Order: existing env -> Supabase CLI token
# file -> 1Password (vibe_coding / "Supabase CLI Personal Access Token").
# Never echoes the token.
set -euo pipefail
server=(npx -y @supabase/mcp-server-supabase@latest "$@")

if [[ -n "${SUPABASE_ACCESS_TOKEN:-}" && "${SUPABASE_ACCESS_TOKEN}" != '${SUPABASE_ACCESS_TOKEN}' ]]; then
  exec "${server[@]}"
fi
unset SUPABASE_ACCESS_TOKEN

token_file="${SUPABASE_ACCESS_TOKEN_FILE:-$HOME/.supabase/access-token}"
if [[ -s "$token_file" ]]; then
  SUPABASE_ACCESS_TOKEN="$(tr -d '\r\n' < "$token_file")"
  export SUPABASE_ACCESS_TOKEN
  exec "${server[@]}"
fi

if command -v op >/dev/null 2>&1; then
  # Desktop sessions have no op sign-in; use the managed service account.
  sa="$HOME/.config/ai-devops/op-service-account"
  # A missing, empty or unexpanded token in the launching app's env made op fail
  # with "No accounts configured"; always prefer the managed file when present.
  # Only trust it if it is ours and not readable by group/others.
  if [[ -s "$sa" && -O "$sa" && -z "$(find "$sa" -perm /077 2>/dev/null)" \
        && "${OP_SERVICE_ACCOUNT_TOKEN:-}" != ops_* ]]; then
    OP_SERVICE_ACCOUNT_TOKEN="$(cat "$sa")"; export OP_SERVICE_ACCOUNT_TOKEN
  fi
  # Cache it once (owner-only file) so later starts never depend on 1Password.
  if tok="$(op read 'op://vibe_coding/Supabase CLI Personal Access Token/credential' 2>/dev/null)" && [[ -n "$tok" ]]; then
    (umask 077; mkdir -p "$(dirname "$token_file")"; printf '%s' "$tok" > "$token_file")
    SUPABASE_ACCESS_TOKEN="$tok"; export SUPABASE_ACCESS_TOKEN; unset tok
    exec "${server[@]}"
  fi
fi

echo "supabase-mcp: no SUPABASE_ACCESS_TOKEN, no $token_file, and no usable op CLI/1Password read" >&2
exit 1
