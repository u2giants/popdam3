---
summary: Operator runbook for the Windows render agent: uninstall, reinstall, verify and unattended install via popdam-agent.ini.
kind: ops
status: current
read-when: installing or repairing the Windows agent
---

# PopDAM Windows Agent — Operator Runbook

This guide covers how to uninstall, reinstall, and verify the Windows Render Agent.
All commands must be run in **PowerShell as Administrator** (prefer **pwsh 7**).

Two install modes exist:

| Mode | How it runs | Use when |
|------|-------------|----------|
| **Scheduled Task** (`install-scheduled-task.ps1`) | Interactive logon session | You need Adobe Illustrator COM (the current agent build does **not** use Illustrator) |
| **Windows Service** (`install-service.ps1`) | Boot-time service via NSSM, **no login** | Headless render PC — this is the preferred production mode |

**PDF text extraction works in both modes** (mupdf + Indra OCR (tesseract.js fallback) + AI vision are in-process).
Illustrator COM automation does **not** work in service mode (Session 0 has no interactive desktop).

---

## 1. Standard Uninstall (keeps config for reinstall)

Use this when you plan to reinstall immediately and want to keep your pairing code and settings.

```powershell
cd "C:\path\to\scripts\windows-agent"
.\uninstall-service.ps1 -KeepConfig
```

**What it removes:**
- Scheduled task
- Windows service `PopDAMWindowsAgent` (if present)
- Install directory (`C:\Program Files\PopDAM\WindowsAgent`)
- Temp artifacts, shortcuts, registry entries

**What it keeps:**
- `%ProgramData%\PopDAM\agent-config.json` (your pairing code & settings)
- `%ProgramData%\PopDAM\logs\` (your log history)

---

## 2. Deep-Clean Uninstall (removes everything)

Use this when the agent is misbehaving after a reinstall, or you want a completely fresh start.

```powershell
cd "C:\path\to\scripts\windows-agent"
.\uninstall-service.ps1
```

That's it — deep-clean is the **default**. Everything PopDAM-related is removed:
- Scheduled task
- Windows service `PopDAMWindowsAgent`
- Install directory
- Config, logs, and all settings
- Temp files left by rendering tools
- Start Menu shortcuts
- Add/Remove Programs entry

**After deep-clean, you will need to re-enter your pairing code during reinstall.**

### If files are locked

If the uninstall reports "LOCKED" items, it means the agent is still running:

1. Reboot the computer
2. Run the uninstall script again before logging in to PopDAM

---

## 3. Reinstall

### Option A: Using the installer (.exe)

1. Run the deep-clean uninstall first (see above)
2. Download the latest `popdam-windows-agent-setup.exe` from GitHub Releases
3. Run the installer as Administrator
4. Enter your server URL and pairing code when prompted
5. The installer will create the scheduled task and start the agent

### Option C: Unattended install with a preset file (for AI sessions)

The installer reads `popdam-agent.ini` (template: `scripts/windows-agent/popdam-agent.ini.example`) placed next to `popdam-windows-agent-setup.exe`, or from `/CONFIG=<path>`. Keys under `[agent]`: `server_url`, `pairing_code`, `drive_letter`, `nas_unc`. With the file present the GUI opens pre-filled; add `/S` for a fully silent install. A preset file always rewrites `%ProgramData%\PopDAM\agent-config.json` (forces re-pairing). Create the pairing code as in §9 "Pairing code without the UI", write it only into the .ini, and delete the .ini after install. The server URL field defaults to `https://qsllyeztdwjgirsysgai.supabase.co`.

### Option D: Upgrade in place (when PopDAM says "Installer needed")

`popdam-windows-agent-setup.exe /S /UPGRADE` replaces Node, the packages and the code. It keeps the pairing, `.env`, the launcher and the start-up mode (service or task), and needs no preset file. **On the service machine use only this option.** Options A and C delete the service, rewrite `.env` (losing tool paths such as `POPPLER_PATH`) and replace the service launcher.

1. Take a maintenance lease (section 11) and wait for `idle_receipt`, so no render is cut off.
2. Stop the service or task. The installer refuses to run while the agent is running.
3. Copy the install folder to a dated folder next to it. This is the rollback.
4. Run the installer elevated with `/S /UPGRADE`. Exit code 0 means every file was replaced.
5. Start the service or task. Check that Settings shows the new Node version and no "Installer needed" badge.

Learned from the December 25, 2026 run (Node 20 to 24, about one minute of downtime):

- Check for a running TIFF scan first (Settings → File Health → TIFF Compression). It can take 90 minutes, and a restart loses it.
- The lease controller runs from the same `node.exe`. End it after `idle_receipt` and before the installer, or the file is in use.
- Start the installer detached from an SSH session, so a dropped connection cannot cut it off.
- Until the lease expires the agent also postpones code updates; it takes the next one at its following check.

Rollback: stop the agent, put the copied folder back, start the agent.

### Option B: Manual install with scripts

1. Run the deep-clean uninstall first
2. Copy the new agent files to `C:\Program Files\PopDAM\WindowsAgent\`
3. Create your `.env` file or `agent-config.json` with your pairing code
4. Run **one** of the install scripts:

```powershell
# Headless (preferred): Windows service, runs with no login
.\install-service.ps1

# Interactive: Scheduled Task (only if you need Illustrator COM)
.\install-scheduled-task.ps1
```

Both install scripts automatically perform a **preflight scrub**:
- Removes any existing scheduled task (exports its XML to `%ProgramData%\PopDAM\backup\` first)
- Removes any previous `PopDAMWindowsAgent` service
- Cleans stale temp files
- Recreates config/log directories

### Service-mode notes (`install-service.ps1`)

- The service is named **`PopDAMWindowsAgent`** and wraps `popdam-launcher.bat` with [NSSM](https://nssm.cc).
- Default account is **LocalSystem** — no password, starts at boot, survives logoff/reboot.
- Pairing is preserved: `%ProgramData%\PopDAM\agent-config.json` is never touched.
- **PDF text extraction and thumbnail rendering work.** Ghostscript, Poppler, ImageMagick, Inkscape, Indra OCR and tesseract.js all run in Session 0.
- **Adobe Illustrator COM does not work** in service mode (no interactive desktop). The current agent build does not use Illustrator anyway.
- `popdam-launcher.bat` uses `ping` (not `timeout`) for its restart delay so it works without a console.
- Rollback to the interactive task: `.\install-scheduled-task.ps1` (the service is removed first).
- Remove the service: `.\uninstall-service.ps1 -KeepConfig`.

---

## 4. Post-Install Verification

After installing (or any time you want to check health):

```powershell
.\verify-agent.ps1
```

This checks and reports:
- **Scheduled task**: exists, running state, last result code, trigger configuration
- **Install directory**: all required files present, agent version
- **Config**: agent-config.json exists and has required keys
- **Logs**: last 20 lines of each log file
- **Legacy service**: warns if the old service is still registered

### What "Last Result" codes mean

| Code | Meaning |
|------|---------|
| 0 | Success — agent is running normally |
| 267009 | Task hasn't run yet — start it or log out/in |
| 1 | Generic error — check `agent-error.log` |
| 267014 | Task was stopped by a user |

---

## 5. Troubleshooting

### Agent won't start after reinstall
1. Run `.\verify-agent.ps1` to identify what's wrong
2. If "Last Result: 1", check `%ProgramData%\PopDAM\logs\agent-error.log`
3. Common causes:
   - Invalid or expired pairing code → get a new one from PopDAM Settings
   - NAS drive not mapped → check `drive-map.log`
   - Files locked from previous install → reboot, deep-clean, reinstall

### Agent keeps restarting (crash loop)
1. Stop the task: `Stop-ScheduledTask -TaskName "PopDAM Windows Render Agent"`
2. Check logs: `Get-Content "$env:ProgramData\PopDAM\logs\agent-error.log" -Tail 50`
3. Deep-clean and reinstall if needed

### Temp disk space filling up

The agent creates temp files in `%TEMP%` during rendering:

| Prefix | Source | Contents |
|--------|--------|----------|
| `popdam-gs-*` | Ghostscript | Intermediate PNG output |
| `popdam-ink-*` | Inkscape | Intermediate PNG output |
| `popdam-im-*` | ImageMagick | Intermediate JPEG output |
| `magick-*` | ImageMagick internal | Pixel buffer temp files |

Each renderer cleans up in a `finally` block normally. When the agent crashes or files are locked by Windows (antivirus, indexer), cleanup doesn't run. Over weeks this can accumulate tens of GB.

**Built-in janitor** (`janitor.ts`): runs at startup and every hour; only deletes items older than 24 hours with known prefixes; logs bytes freed.

If the janitor isn't keeping up or the disk is already full:

```powershell
.\cleanup-temp.ps1
```

This script stops the agent task, deletes all stale PopDAM/ImageMagick temp artifacts, truncates oversized log files (keeps last 1000 lines), restarts the agent, and prints before/after free disk space. Use `-StaleHours 0` to delete all matching temp files regardless of age.

**If you need to clean manually** (e.g., disk full before script can run), delete from `%TEMP%`:
- Directories starting with `popdam-gs-*`, `popdam-ink-*`, `popdam-im-*`
- Files starting with `magick-*`
- `%ProgramData%\PopDAM\logs\` — safe to delete entirely; agent recreates on start

**Do not** delete other files in `%TEMP%`.

---

## 6. Quick Reference

| Action | Command |
|--------|---------|
| Deep-clean uninstall | `.\uninstall-service.ps1` |
| Uninstall (keep config) | `.\uninstall-service.ps1 -KeepConfig` |
| Install (headless service) | `.\install-service.ps1` |
| Install (interactive task) | `.\install-scheduled-task.ps1` |
| Verify | `.\verify-agent.ps1` |
| Start service | `Start-Service PopDAMWindowsAgent` |
| Stop service | `Stop-Service PopDAMWindowsAgent` |
| Start scheduled task | `Start-ScheduledTask -TaskName "PopDAM Windows Render Agent"` |
| Stop scheduled task | `Stop-ScheduledTask -TaskName "PopDAM Windows Render Agent"` |
| View error log | `Get-Content "$env:ProgramData\PopDAM\logs\agent-error.log" -Tail 50` |
| Clean temp files | `.\cleanup-temp.ps1` |

## 7. Self-update pointer (`WINDOWS_LATEST_BUILD`) — read this if the agent is stuck on an old version

The agent's self-updater (`apps/windows-agent/src/updater.ts`) checks on startup + every 10 min, compares its version to `admin_config.WINDOWS_LATEST_BUILD.version` (component-wise), downloads `download_url`, **verifies `checksum_sha256`**, hot-swaps `dist/`, and restarts. If that pointer is stale, the agent never updates even though publishes "succeed".

### What updates by itself, and what needs the installer (#2184)

| Change | How it arrives |
|---|---|
| Agent code (`apps/windows-agent/src`, `packages/agent-common`) | By itself, within about 10 minutes |
| Node version (`apps/windows-agent/.node-version`) | Installer (section 3, Option D) |
| Runtime packages in `apps/windows-agent/package-lock.json` | Installer |
| Shared folder rules (`packages/path-filters`) | Installer |
| Development-only packages | Nothing to deliver |
| Launcher, service or task scripts | By hand; no release delivers them to an existing install |

Each release carries a `runtime_id`, a fingerprint of the three installer rows, computed by `scripts/windows-agent/runtime-id.mjs`. The installer records it in `runtime.json` next to `node.exe`. When a release needs a different one, the agent keeps its current version, reports `installer_required` once and Settings shows "Installer needed". A machine without that file reports `unknown` and accepts only releases with the baseline fingerprint in `apps/windows-agent/src/runtime-id.ts`. Never copy or edit `runtime.json` by hand: it states what the installer put there. When you write `WINDOWS_LATEST_BUILD` by hand (below), include the release's `runtime_id` and `node_version`.

**2026-07-03 incident:** the pointer was frozen at `0.16.1.147` since the **2026-06-20 Virginia cutover**. `publish-windows-agent.yml` had notified the cloud via the `notify-build` edge function using `DEPLOY_WEBHOOK_KEY`, which wasn't set in the new project — and the step was `continue-on-error: true`, so it 401'd silently. Fixed by writing the pointer via **PostgREST + `EXTERNAL_SUPABASE_SERVICE_ROLE_KEY`** (same as `publish-bridge-agent.yml`) with `curl -sf` and no `continue-on-error`. The server no longer has the `notify-build` message (removed 2026-12-31, #2108); do **not** add it back.

**Manually unblock a stuck agent** (upsert against prod `qsllyeztdwjgirsysgai`, not the decommissioned Ohio project):
```sql
insert into admin_config (key, value, updated_at) values ('WINDOWS_LATEST_BUILD', jsonb_build_object(
  'version','<new version>',
  'download_url','https://github.com/u2giants/popdam3/releases/download/windows-agent-latest/popdam-windows-agent-dist.zip',
  'installer_url','https://github.com/u2giants/popdam3/releases/download/windows-agent-latest/popdam-windows-agent-setup.exe',
  'checksum_sha256','<sha256 of that exact zip>',  -- REQUIRED to match, or the update aborts
  'runtime_id','<runtime id from the publish run>', 'node_version','<Node version>',
  'commit_sha','<git sha>', 'published_at', now()::text), now())
on conflict (key) do update set value=excluded.value, updated_at=now();
```
Get the checksum by downloading the release zip and running `sha256sum`. The agent picks it up within ~10 min.

## 8. Compat-thumbnail audit (fix `.ai` warning-page thumbnails in bulk)

Some `.ai` thumbnails render Adobe's "saved without PDF Content" warning page instead of artwork (an earlier render used the PDF layer). **Settings → Windows Agent → "Audit AI Compat Thumbnails"** OCR-detected these — but as of 2026-07-03 it uses a **perceptual hash** (`compat-audit.ts`, `COMPAT_REF_HASHES`), because the old OCR looked for "compatibility" while the page says "Compatible" (flagged 0). The audit hashes every `.ai` thumbnail, clears the warning ones (`thumbnail_url=null`), and re-queues them for **native (Inkscape) render**, which recovers the real artwork. Triggers: `COMPAT_AUDIT_PREVIEW` (read-only report) and `COMPAT_AUDIT` (clear + re-render) requests in `agent_requests`. A full ~46k scan takes ~8 min. **Do not** use the ".ai Sentinel Cleanup" delete flow for these — the files contain real artwork (see AGENTS.md `.ai` quirk).

The notice detector keeps its recorded grayscale hashes and comparison limit,
but verifies that a matching thumbnail is essentially monochrome. Substantial
color rules out the generated warning page: horizontal colored artwork can share
its sparse grayscale hash. Blank rejection remains a separate check. Grayscale
artwork can still collide, and some differently arranged warning pages are not
covered by the recorded hashes; retain source evidence when investigating either.

### Original embedded AI preview fallback

When the normal AI renderers and exact sibling lookup fail, the Windows agent can
use the JPEG saved inside that same source file's XMP metadata, or the original
TIFF preview whose validated byte range is declared by a DOS binary EPS header.
It reads at most 512 KiB from each end plus a TIFF preview capped at 4 MiB,
caps decoded preview pixels, rejects blank and compatibility-notice images,
and never enlarges the preview. These saved
previews are commonly 256 pixels; they restore honest browsing/search coverage
without claiming a full native render. The source file and asset identity remain
unchanged. Files without a valid saved preview retain their existing failure.
An AI-named source with a real Photoshop `8BPS` header uses the existing PSD
renderer chain; neither the filename nor its recorded type is rewritten.


For PSD/PSB sources whose normal decoders and exact siblings fail, the same
extractor can use an intact Photoshop RGB JPEG resource (1036) saved before a
damaged layer section. It bounds image resources to 4 MiB, validates every
resource/name/thumbnail extent and JPEG dimensions, and retains the same pixel,
blank, compatibility-notice and no-enlargement guards. It does not interpret
BGR resource 1033 or repair source bytes. A saved preview may be only 160 pixels;
a blank, malformed or absent preview leaves the ordinary failure visible.

## 9. Moving the agent to another machine (lessons from edge-alien → edge-dev, 2026-10-01)

The agent was moved from **edge-alien** to **edge-dev** on 2026-10-01 so edge-alien could be reformatted, and moved back to the freshly installed edge-alien on 2026-10-05 (see the end of this section). **The agent runs on edge-alien now.** Every problem hit on either move is listed here with the fix.


### Order that worked

1. Install the five tools on the new machine (below).
2. Create a pairing code (below), keeping the agent name `windows-render-agent`.
3. Stop **and disable** the agent on the old machine.
4. Install the agent on the new machine, then start it.
5. Check that the NAS maps, then queue one test job and confirm `render_queue.claimed_by` is the new agent and `status=completed`.

Only one machine should run the agent at a time. Pairing uses the same agent name (`windows-render-agent`). The pair route upserts on `agent_name`, so the new pairing replaces the old machine's key and keeps the same `agent_registrations.id`. The old machine then fails to authenticate. That is expected, but stop it first anyway so it doesn't keep retrying.

### Problems hit, and what to do

| # | Problem | Cause | Do this next time |
|---|---------|-------|-------------------|
| 1 | `winget install ArtifexSoftware.GhostScript` reports "No package found" | Ghostscript is not in winget | Download `gs*w64.exe` from the GitHub releases of `ArtifexSoftware/ghostpdl-downloads` and run it with `/S`. It installs to `C:\Program Files\gs\gs<ver>\bin\gswin64c.exe`. |
| 2 | The agent logs "Poppler not found" | The winget Poppler package (`oschwartz10612.Poppler`) puts `pdftoppm.exe` under `%LOCALAPPDATA%\Microsoft\WinGet\Packages\oschwartz10612.Poppler_*\poppler-<ver>\Library\bin\`, a folder the agent does not search | Add `POPPLER_PATH=<full path to pdftoppm.exe>` to the install-dir `.env`. Note that this path is per-user. |
| 3 | Writes to `C:\Program Files\PopDAM` are denied | The Claude session is not elevated | Run each admin step as a script through `Start-Process pwsh -Verb RunAs -Wait`. Every run shows a UAC prompt that someone at the console has to accept. One prompt was cancelled; retrying worked. Batch the admin steps into as few scripts as possible. |
| 4 | `install-scheduled-task.ps1` fails with a parse error ("string is missing the terminator") | The file is UTF-8 without a BOM and contains box and em-dash characters, which Windows PowerShell 5.1 misreads | Run it with **pwsh 7**, not `powershell.exe`. |
| 5 | The agent crashes at start with `Cannot find module '@popdam/path-filters'` | A manual install copied `package.json` and ran `npm ci`. The `file:../../packages/path-filters` dependency became a junction pointing to `C:\Program Files\packages\path-filters`, which does not exist. | Build `packages/path-filters` in a scratch copy (`npm i typescript@5`, then `tsc`). Delete the junction and copy `package.json` plus `dist\` into `node_modules\@popdam\path-filters`. **Better:** use the release installer `popdam-windows-agent-setup.exe`, which bundles it. The installer can run unattended with a `popdam-agent.ini` preset (§3 Option C). |
| 6 | `npm` fails with `EEXIST ... _cacache\tmp` | The local npm cache was corrupt or in use | Pass `--cache <scratch folder>`. |
| 7 | The scheduled task shows result **255** and "Ready" after the first start | On first run the agent self-updated from 0.16.4 to the release build. The swap restart ended that first run. | Start the task again. The second start stayed up (result 267009 while running). Check the heartbeat in `agent_registrations`, not the process list. A non-elevated shell cannot see the elevated `node.exe` command line. |
| 8 | The NAS map fails with `System error 86` (wrong password) on both Z: and Y: | `admin_config.WINDOWS_AGENT_NAS_USER/PASS` still held an old pre-rotation login. The NAS passwords had been rotated that day. | Use the current NAS service-account login from 1Password (`vibe_coding` vault). First test it with `net use` against the main share from the new machine, then update `WINDOWS_AGENT_NAS_USER` and `WINDOWS_AGENT_NAS_PASS` in `admin_config`. The PopSG (styleguides) NAS password is no longer in `admin_config`: save it in PopSG Settings → NAS → Password, which stores it in Supabase Vault (popcre/shared-db#4168). The agent picks them up on its next heartbeat. |
| 9 | SSH commands to edge-alien broke on quoting | The remote shell is Windows PowerShell, so `&` and `\"` get mangled | Send scripts with `powershell -NoProfile -EncodedCommand <base64 UTF-16>`. |
| 10 | `Get-ScheduledTask` over SSH found no PopDAM task, although `schtasks /query` did | Quoting and filtering differences in the SSH session | Use `schtasks /end` and `schtasks /change /disable` with `/tn 'PopDAM Windows Render Agent'` inside an encoded script. Then kill any leftover `node.exe` under `C:\Program Files\PopDAM` and the `popdam-launcher` `cmd` process. |
| 11 | A long log grep over SSH on edge-alien hung for more than 120 s | Large log files read over SSH | Use `-Tail` on the logs. Don't run `Select-String` over whole log files remotely. |
| 12 | The agent's cmd window floods with JSON logs it never showed on edge-alien | The release installer's launcher redirects stdout/stderr to `%ProgramData%\PopDAM\logs\agent.log` and `agent-error.log`. The manual-install `scripts/windows-agent/popdam-launcher.bat` used to print to the console instead. | Use the fixed launcher (redirects like the installer), or prefer `popdam-windows-agent-setup.exe`. The visible window is normal for the interactive task; it should stay almost empty. |
| 13 | `agent.log` fills with the same idle lines every few seconds | The 3s poll loop logs "NAS already accessible" and "No render jobs available" at debug. `LOG_LEVEL` defaults to `info`, which hides them. | Leave `LOG_LEVEL` unset (or `info`) in production. Set `LOG_LEVEL=debug` in the install-dir `.env` only while troubleshooting. |
| 20 | As a Windows service, NAS preflight fails with `NAS mapped but path "Z:\" not readable: ENOENT` even though credentials are correct | `New-SmbMapping` is unreliable in Session 0 (service context): it can leave no DOS drive letter that Node's `fs.access` can see. `net use` creates a real device. | `buildSmbMappingScript` in `apps/windows-agent/src/nas-mapper.ts` now uses `net use` (secrets still passed via child env, never in agent argv). If an old dist is still installed, patch `dist\nas-mapper.js` the same way or ship a new agent build. `nas-mapper.js.bak-pre-netuse` is the pre-patch backup. |
| 21 | A merge to `main` touching `apps/windows-agent/**` produced no "Publish Windows Agent" run (2026-10-22, #348) | GitHub occasionally delivers no push-event runs for a commit | `gh workflow run publish-windows-agent.yml --ref main` (manual dispatch added in #467). Proven 2026-10-22: service mode (`PopDAMWindowsAgent`, AUTO_START, LocalSystem) restarts with nobody signed in, self-updates, maps the NAS and heartbeats (#162). |

### Pairing code without the UI

Insert a row into `agent_pairings` (application row data, not a schema change) with the production service-role key from 1Password. Use the fields `pairing_code` (format `XXXX-XXXX-XXXX-XXXX` from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), `agent_type='windows-render'`, `agent_name='windows-render-agent'`, `status='pending'` and `expires_at`. Write the code straight into the install-dir `.env` as `POPDAM_PAIRING_CODE`, next to `SUPABASE_URL=https://qsllyeztdwjgirsysgai.supabase.co` and `AGENT_NAME=windows-render-agent`. Never print the code in chat. After pairing, the code is removed from config and `agent_key` is saved to `%ProgramData%\PopDAM\agent-config.json`.

### Do not

- Don't install Illustrator. It is not used.
- Don't pair under a new agent name unless you mean to keep two agents. A second name creates a second registration.
- Don't leave the old machine's task enabled. It restarts at logon.
- Don't run `install-scheduled-task.ps1` with Windows PowerShell 5.1.
- Don't run the scheduled task and the `PopDAMWindowsAgent` service at the same time — pick one install mode.
- Don't trust `admin_config` NAS credentials without testing them first with `net use`.

### Moving back to edge-alien (fresh Windows) — done 2026-10-05

The agent is back on edge-alien (0.16.4.165, same `agent_registrations.id` `d287e3f9-…`). edge-dev's task is stopped and **disabled**. The checklist was:

1. Install the tools: winget `Inkscape.Inkscape`, `ImageMagick.ImageMagick`, `oschwartz10612.Poppler`, `UB-Mannheim.TesseractOCR`, `Microsoft.VCRedist.2015+.x64`, plus Ghostscript from Artifex. Also Git, Node, pwsh 7 and Python 3.13 (the service installer builds the Indra OCR venv at `C:\ProgramData\PopDAM\indra` from it).
2. Enable OpenSSH Server and add the `916-alien` public key (1Password) to `C:\ProgramData\ssh\administrators_authorized_keys`.
3. On edge-dev, run `schtasks /end` and `/change /disable` for the task.
4. Pair with the release installer, add `POPPLER_PATH` to the install-dir `.env`, restart the task, test the NAS and queue a test job.

New problems hit on this move:

| # | Problem | Cause | Do this next time |
|---|---------|-------|-------------------|
| 14 | `gswin64c.exe` exits with `0xC0000135` and prints nothing | A fresh Windows has no Visual C++ runtime (`vcruntime140.dll`) | `winget install Microsoft.VCRedist.2015+.x64` before or after Ghostscript. |
| 15 | `Add-WindowsCapability` for OpenSSH Server fails with "Class not registered" | The DISM cmdlets don't work under pwsh 7 (Store install) | Elevated: `dism.exe /Online /Add-Capability /CapabilityName:OpenSSH.Server~~~~0.0.1.0`. It downloads ~250 MB and can take ~30 min. Leave sshd's default shell as `powershell.exe`; the Store pwsh can't be used as sshd's `DefaultShell`. |
| 16 | The installer pre-filled the decommissioned Ohio URL (`ryltkzzernhwnojzouyb`) | Builds before commit `2e5718e1` had the old default | Check the Server URL field says `https://qsllyeztdwjgirsysgai.supabase.co`. Leave the optional **NAS Drive Mapping** fields blank: the agent maps Z:/Y: itself from `admin_config` with credentials, while the installer's launcher mapping runs `net use` without any. |
| 17 | Claude couldn't fill in the installer's fields | The installer runs elevated, and Windows (UIPI) blocks a non-elevated session from driving elevated windows | Have the person at the console type them, or use Option C (`popdam-agent.ini`). Put the pairing code on the clipboard (`Set-Clipboard`) rather than in chat. |
| 18 | `ssh-keygen -N '""'` created a key with a passphrase of two quote characters | pwsh 7.3+ passes `'""'` literally to native programs | Use `-N ''` in pwsh. |
| 19 | 1Password CLI calls fail with "a vault query must be provided" | Service-account tokens (`OP_SERVICE_ACCOUNT_TOKEN`) need an explicit vault | Pass `--vault <id>` or use `op://<vault-id>/<item-id>/<field>` references (take both ids from `op item list --format json`). |

## 10. Indra OCR self-check and self-install (agent >= 0.16.9)

The OCR engine (Python venv + models under `C:\ProgramData\PopDAM\indra`) is provisioned **outside** the shipped code — `install-service.ps1` sets it once, and OTA updates only swap code, so a box installed before Indra existed silently OCR'd with tesseract.js. From 0.16.9 the agent closes that gap itself:

- **Startup check:** `INDRA_OCR_PYTHON`, the interpreter, and the model files are checked at startup in the background, then verified by loading the model.
- **Self-install:** if anything is missing the agent provisions in the background — venv, `pip install indra-ocr==1.2.0`, models at revision `v1.2.0`, model-load verification (loads the model from the directory it just provisioned) — then activates it for the current process and best-effort writes machine-level environment variables for the next start. If the engine is already on disk it is verified by loading the model — no download — unless verification fails, in which case it falls through to a full reprovision (snapshot re-fetches mismatched files).
- **Panel status:** Settings → Windows Render Agent shows `OCR engine: Indra (ready)`, `Indra installing…`, or `Indra missing / install failed, using tesseract.js (<detail>)` on every heartbeat. The panel reports `installing` (with the current step in the detail) for the **whole** provisioning window — including the verify of an engine that already looks installed — and only settles to `ready` / `missing` / `error` at the end. It will not keep saying `ready` while a broken engine is being reprovisioned.
- **Cross-process lock:** provisioning takes a lock file at `C:\ProgramData\PopDAM\indra.provision.lock`. Every agent process on the machine shares `C:\ProgramData\PopDAM\indra`; the lock makes a restarted or second process queue instead of racing the venv/pip/model download. The holder refreshes the lock heartbeat every 30 s (`LOCK_HEARTBEAT_MS`); a lock is stolen when it goes 2 min without a heartbeat (`LOCK_STALE_MS`) or its holding PID is gone past a 30 s grace window. A waiter gives up after 30 min (`LOCK_WAIT_MS`), reporting `another agent on this computer has been installing Indra for 30 minutes` and falling back to tesseract.js. Whole provisioning is budgeted to 28 min (`PROVISION_BUDGET_MS`), and any timed-out step kills its full child-process tree (`taskkill /T /F` on Windows).
- **Why 1.2.0 on both agents:** intentional upgrade from PR #1327 on both the Windows agent and the NAS bridge agent; earlier stored OCR text is not re-read, and newly read pages may differ slightly — the OCR improvement is the point.
- **Path escaping:** env-sourced paths (`INDRA_OCR_MODEL_DIR`) are embedded into generated Python as JSON string literals and into PowerShell as single-quoted strings (`''` for a quote). Paths with spaces, `'`, or `"` are safe; no quote-free assumption is required.
- **Never blocking:** a failure leaves extraction on tesseract.js for that run; the panel shows the reason.
- **Manual path:** `scripts/windows-agent/install-service.ps1` (same pins). No system Python 3.11+ → the panel reports `no system Python found` and the agent stays on tesseract.js.
- **Open plan:** lock windows, version check and tests — [issue #1329 plan](plans/issue-1329-indra-provisioning-lock-and-version-check.md) (read its STATUS first).

## 11. Maintenance lease (pause new work on EDGE-ALIEN, agent >= 0.17.6)

To pause the render agent for a short maintenance window, run the installed controller from an **elevated** administrator shell on EDGE-ALIEN (an SSH session with the `administrators_authorized_keys` key is elevated):

```powershell
& 'C:\Program Files\PopDAM\WindowsAgent\node.exe' 'C:\Program Files\PopDAM\WindowsAgent\dist\maintenance-controller.js' --seconds 180
```

It creates `C:\ProgramData\PopDAM-managed-controller` (Administrators own it; only SYSTEM and Administrators can write), writes one lease of 60–290 seconds, confirms the agent's own trust check accepts it, and prints JSON lines: `lease_issued`, `idle_receipt` (the agent's zero-work receipt once its work drains and the backend confirms the deferral), then `lease_expired`. It refuses a second lease while one is active. The lease expires on its own and claims resume; exit code 2 means no idle receipt arrived before expiry. Source: `apps/windows-agent/src/maintenance-controller.ts`; agent side: `maintenance-lease.ts`.

## 10. Factory approval forms (Disney FAMA / NBCU LMS)

Every 2 minutes the agent asks agent-api `claim-factory-approval-forms` for pending
rows of `core.factory_approval_form` (shared-db#7070), downloads each PDF from bucket
`factory-approval-forms` by signed URL, reads embedded text (Indra OCR when a page has
none), parses it (`packages/agent-common/src/factory-approval-parse.ts`) and posts
`complete-factory-approval-form`, which calls `core.record_factory_approval_form_ocr`.
Unreadable forms go to `failed` with the reason in `ocr_error`.

FAMA embedded text comes out of order (all labels, then all values), so the FAMA
parser recognises values by shape (`(FAC-nnnnnn)` line, 12-char ID, M/D/YYYY date).
Real samples are not in the repo; to test against them set `FAMA_SAMPLE_TXT` /
`LMS_SAMPLE_TXT` to extracted text files. Live-verified 2026-11-24 11:44 PM EST on agent
0.17.0.225 (both samples → `done`, values copied into `core.factory_approval`).
Open hardening plan (retry vs fail, bounded download, parser fallbacks): [issues #1341/#1346 plan](plans/issue-1341-1346-factory-approval-form-reader.md) — read its STATUS first.

## 12. TIFF compression (Settings → File Health → TIFF Compression)

**Who does what (#2543).** The Windows agent finds the TIFF files and reads their dates, on the second file server. The Bridge Agent compresses them and removes kept originals, on the main file server. Synology Drive does not notice a change made from inside a container. So after each compressed file the Bridge Agent opens it once for writing over the network and closes it, without writing (`sync-notice.ts`); Drive then sends the smaller file, with its date, to the second server. Setting the date again is not enough. The login for this is in the bridge's `.env` (`NAS_SMB_SHARE`, `NAS_SMB_USER`, `NAS_SMB_PASSWORD`; the password is also in 1Password). It may use the artwork share only. Without it, or when the open fails (a warning in the bridge log), the second server gets the smaller file at the next normal save. Never compress on the second server: nothing flows back, so the main server keeps the large file. A file changed there also gets a second copy with "Conflict" in its name once the main server's copy changes.

`apps/bridge-agent/src/tiff-lossless.ts` deflates the stored image bytes of an uncompressed TIFF and copies everything else as it is. It never decodes colours, so colour space, bit depth, colour profile, spot and alpha channels, Photoshop layers, resolution and metadata stay the same. Do not go back to an image library or ImageMagick for the rewrite: both drop some of that (#2318).

- **Left unchanged:** a file that cannot be carried over in full is not touched. The job shows as Failed with "Left unchanged:" and the reason, for example an already compressed file, BigTIFF, camera raw data, a content signature or data outside the TIFF structure.
- **Order of work** (`tiff-compress.ts`): write the compressed version to a working file and compare its stored bytes and tags with the original (`verifyTiffLossless`); an image library must also open it and see the same pages. Copy the original beside the file and compare the copy. Rewrite the artwork in place and compare it with that copy. Only then does "Process" remove the copy; "Test" keeps it as `_big`. Any difference puts the original back. If someone saves the file meanwhile, writing stops, their file stays, and the original is kept beside it as `<name>.popdam_original.tmp`; the job says so.
- **Dates:** the artwork is rewritten in place, so its creation date, owner and access rights never change, and its modified date is put back. The server cannot read a creation date itself. A `_big` file has the original's modified date and a new creation date.
- **Do not use Node's `copyFile` on artwork:** it also sets the access mode, which can remove a Synology file's permission list.
- **Working files end in `.tmp`**, which the sync skips. `<name>.popdam_original.tmp` is always a full, compared copy of the original. If one stays beside the artwork, the next run refuses the file and says so: compare the two before removing either.
- **Delete Originals** compares the compressed file with its `_big` file again, and removes `_big` only when nothing is missing. Otherwise the original stays and the reason shows under the file name.
- **Interrupted jobs:** after a start, the agent first gets back the job it did not finish. If the file holds only parts of the original and of the compressed version, it puts the original back; anything else was saved by someone since, and stays (`recoverInterrupted`). The job then shows as Failed and can be run again. A normal stop waits up to 7 seconds for a running job.
- **Lost reports:** a finished job is reported again until the server has taken the result, before any new job starts.
- **Record of replaced files:** Clear keeps the rows of compressed files (`new_file_size` is set) and of a running job. Before #2318 it erased them, so older runs have no record.
- **Files changed before #2318:** output of the old code can be recognised by a resolution of exactly 13316915/524288 (25.4 dpi) next to deflate compression with predictor 2.
