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

private_service_account_file() {
  local mode windows_path
  [[ ! -L "$1" && -f "$1" ]] || return 1
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*)
      windows_path="$(cygpath -w "$1")" || return 1
      POPDAM_OP_TOKEN_PATH="$windows_path" pwsh -NoProfile -NonInteractive -Command '
        $ErrorActionPreference = "Stop"
        $file = Get-Item -LiteralPath $env:POPDAM_OP_TOKEN_PATH -Force
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 }
        $acl = Get-Acl -LiteralPath $file.FullName
        $sidType = [Security.Principal.SecurityIdentifier]
        $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        if ($acl.GetOwner($sidType).Value -ne $user) { exit 1 }
        $userAllowed = $false
        foreach ($rule in $acl.GetAccessRules($true, $true, $sidType)) {
          if ($rule.AccessControlType -ne "Allow") { continue }
          $sid = $rule.IdentityReference.Value
          if ($sid -notin @($user, "S-1-5-18")) { exit 1 }
          if ($sid -eq $user) { $userAllowed = $true }
        }
        if (-not $userAllowed) { exit 1 }
      ' >/dev/null 2>&1
      ;;
    *)
      [[ -O "$1" ]] || return 1
      mode="$(stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1" 2>/dev/null)" || return 1
      [[ "$mode" == 600 || "$mode" == 400 ]]
      ;;
  esac
}

if command -v op >/dev/null 2>&1; then
  # Desktop sessions have no op sign-in; use the managed service account.
  sa="$HOME/.config/ai-devops/op-service-account"
  # A missing, empty or unexpanded token in the launching app's env made op fail
  # with "No accounts configured"; prefer the managed file when it is trusted.
  if [[ -s "$sa" && "${OP_SERVICE_ACCOUNT_TOKEN:-}" != ops_* ]]; then
    if private_service_account_file "$sa"; then
      OP_SERVICE_ACCOUNT_TOKEN="$(cat "$sa")"; export OP_SERVICE_ACCOUNT_TOKEN
    else
      echo "supabase-mcp: ignoring $sa (could not verify private permissions)" >&2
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
