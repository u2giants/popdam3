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
  # with "No accounts configured"; prefer the managed file when it is trusted.
  # Trust it only if it is ours and mode 600 or 400. The mode is read with GNU
  # or BSD stat (skipped on Windows, see below); if neither works the file is rejected (fail closed). A symlink
  # is checked as itself (mode 777), so it is always rejected.
  if [[ -s "$sa" && "${OP_SERVICE_ACCOUNT_TOKEN:-}" != ops_* ]]; then
    mode="$(stat -c '%a' "$sa" 2>/dev/null || stat -f '%Lp' "$sa" 2>/dev/null || true)"
    if [[ -L "$sa" ]]; then
      echo "supabase-mcp: ignoring $sa (symlink)" >&2
    elif [[ ! -O "$sa" ]]; then
      echo "supabase-mcp: ignoring $sa (not owned by you)" >&2
    elif [[ "$mode" != 600 && "$mode" != 400 && "$(uname -s)" != MINGW* && "$(uname -s)" != MSYS* && "$(uname -s)" != CYGWIN* ]]; then
      # Git Bash on Windows reports every file as 644: NTFS ACLs, not POSIX
      # modes, protect it there, so only the ownership check applies (#1636).
      echo "supabase-mcp: ignoring $sa (mode ${mode:-unknown}, need 600 or 400)" >&2
    else
      OP_SERVICE_ACCOUNT_TOKEN="$(cat "$sa")"; export OP_SERVICE_ACCOUNT_TOKEN
    fi
  fi
  # Cache it once (owner-only file) so later starts never depend on 1Password.
  # A failed cache write only warns; the token is already in hand. A rotated PAT
  # is picked up after deleting the cache file.
  op_err="$(mktemp)"
  if tok="$(op read 'op://vibe_coding/Supabase CLI Personal Access Token/credential' 2>"$op_err")" && [[ -n "$tok" ]]; then
    rm -f "$op_err"
    (umask 077; mkdir -p "$(dirname "$token_file")" && printf '%s' "$tok" > "$token_file" && chmod 600 "$token_file") \
      || echo "supabase-mcp: could not cache token to $token_file; continuing" >&2
    SUPABASE_ACCESS_TOKEN="$tok"; export SUPABASE_ACCESS_TOKEN; unset tok
    exec "${server[@]}"
  fi
  echo "supabase-mcp: 1Password read failed (service-account file $sa): $(head -c 300 "$op_err")" >&2
  rm -f "$op_err"
fi

echo "supabase-mcp: no SUPABASE_ACCESS_TOKEN, no $token_file, and no usable op CLI/1Password read" >&2
exit 1
