---
summary: Desktop Helper architecture: checkout/check-in workflow, local server and auth, Seafile/SeaDrive transport, OAuth rules and install channels.
kind: living
status: current
read-when: changing the desktop Helper or checkout check-in
---

# POP DAM Helper

The POP DAM Helper is a Windows/macOS Electron desktop app that gives designers a checkout/check-in workflow for source art files. It bridges the web DAM and the local filesystem without requiring designers to manually browse the NAS or handle file conflicts.

---

## How it fits into the system

```
Web DAM (browser)
  │  user clicks "Check Out & Open"
  ▼
helper-api  →  writes helper_tokens row (32-char hex, 5-min TTL)
  │  returns  popdam://checkout?token=X&assetId=Y
  ▼
OS protocol handler  →  opens running Helper
  │
Helper validates token (calls /checkouts/start)
  │  checks for conflicting checkout via unique partial index
  │  creates asset_checkouts row (status: active)
  ▼
Downloads file from Synology NAS
Opens file in native app (Photoshop, Illustrator, etc.)
chokidar watches the file for changes
  │
User edits, saves
  │
User clicks "Check In" in Helper tray popup
  │
waitForFileStable() — polls size+mtime until stable
createSnapshot() — copies file to Snapshots/checkoutId/
/checkouts/prepare-checkin  →  validate hash, get upload path
  │
  ├── Synology/local SMB: temp copy → rename (atomic)
  │       /checkouts/complete-checkin → asset_checkouts: status: complete
  │       Asset unlocked immediately
  │
  └── Seafile upload: uploadQueue sends file to Seafile server
          /checkouts/complete-checkin → asset_checkouts: status: verifying
          Bridge agent (on Synology) polls via claim-checkin-verifications,
          checks on-disk size + quick-hash, calls report-checkin-verification
          → status: complete, asset unlocked
          (T1=30min flag, T2=2h auto-resolve; see docs/idiosyncrasies.md § Seafile check-ins park in verifying)
```

---

## Open Folder on Windows

As a lightweight alternative to the Desktop Helper app, Windows users can register `popdam://` to open asset folders via `C:\PopDAM\popdam-open.js` (invoked by `wscript.exe //E:JScript` under `HKCU\Software\Classes\popdam`, which ensures execution as JScript even if `.js` is associated with Node.js or an editor).

- **Requirement:** `C:\PopDAM\popdam-open.js` must exist before registering the protocol.
- **Installer behaviour:** `install-popdam-protocol.bat`, `install-popdam-protocol.ps1`, and PowerShell Step 2 on the Downloads page stop with exit code `1` without registering `popdam://` if `C:\PopDAM\popdam-open.js` is missing.
- **How to get it:** Open **Downloads** in PopDAM and run **Step 1** under **Manual Protocol Handler Setup → Windows**; it fetches `popdam-open.js` from the current site origin, verifies the `// PopDAM's Windows URL handler.` header, and saves it to `C:\PopDAM\popdam-open.js`.

---

## Repository layout

```
apps/popdam-helper/
├── src/
│   ├── main/                   ← Electron main process (Node.js, CommonJS)
│   │   ├── main.ts             ← App entry, startup sequence
│   │   ├── localServer.ts      ← HTTP server on :47380 for fast dir browsing
│   │   ├── protocol.ts         ← popdam:// URL parsing + dispatch
│   │   ├── checkoutManager.ts  ← In-memory checkout state + file watcher
│   │   ├── damClient.ts        ← All helper-api calls
│   │   ├── synologyClient.ts   ← Synology File Station API (upload)
│   │   ├── http.ts             ← Time limits for every network call
│   │   ├── uploadQueue.ts      ← JSON-file upload queue with retries
│   │   ├── fileOps.ts          ← File copy, stability check, snapshot, sidecar
│   │   ├── rootValidator.ts    ← Validates selected workspace vs. .pop-root.json
│   │   ├── credentials.ts      ← OS credential storage via safeStorage
│   │   ├── config.ts           ← JSON config at userData/config.json
│   │   ├── logger.ts           ← Log file at OS-appropriate userData path
│   │   ├── ipc.ts              ← All ipcMain.handle() registrations
│   │   └── tray.ts             ← System tray / menu-bar popup (380×520px)
│   ├── preload/
│   │   └── index.ts            ← contextBridge.exposeInMainWorld("popdam", api)
│   ├── renderer/               ← React UI for tray popup
│   │   ├── TrayPanel.tsx       ← Active checkouts list, status badges, actions
│   │   └── SettingsPanel.tsx   ← DAM URL, workspace, root mappings, Synology creds
│   └── shared/
│       ├── types.ts            ← Shared interfaces (CheckoutRecord, RootMapping, etc.)
│       └── constants.ts        ← HELPER_VERSION, ROOT_MARKER_FILENAME, timeouts, etc.
├── electron.vite.config.ts
├── electron-builder.yml        ← NSIS (Win) + DMG (Mac), popdam:// protocol
├── tsconfig.node.json          ← Main process (CommonJS, ES2022)
├── tsconfig.web.json           ← Renderer (ESNext, DOM)
└── postcss.config.js           ← Empty stub — prevents Tailwind inheritance from monorepo root
```

---

## Localhost HTTP server (port 47380)

The Helper starts an HTTP server bound to `127.0.0.1:47380` on launch. This lets the web DAM's directory browser bypass the cloud bridge agent for local filesystem listings.

**Endpoints:**

| Method | Path | Response |
|--------|------|----------|
| `GET` | `/status` | `{ ok, version, roots[], storageProviders }` |
| `GET` | `/browse?path=X` | `{ ok, path, entries: DirEntry[], listed_at }` |
| `GET` | `/auth/callback` | HTML page; completes the Microsoft OAuth PKCE flow (see Authentication) |
| `POST` | `/editor-event` | `{ ok }`; receives `{ event, path }` from the Photoshop plugin (see Photoshop integration) |

**Path resolution for `/browse`:** `path=""` returns configured root mappings. `path="root_id/sub/dir"` resolves the first segment as a `root_id` against `config.rootMappings`, joins the remainder as a subpath. If the first segment is not a known root ID, the full path is treated as an absolute local path (power-user mode).

**CORS:** Restricted to `*.designflow.app` and `localhost`. Other origins get a 403.

**Port:** Fixed at 47380 (hardcoded in `localServer.ts` and probed in `DirectoryBrowserTab.tsx`). See Known Quirks #32 for why it's fixed rather than dynamic.

**Failure mode:** `EADDRINUSE` logs a warning and the Helper continues — the directory browser falls back to the bridge agent path automatically.

---

## Web DAM integration (`DirectoryBrowserTab.tsx`)

On mount, the component probes `http://localhost:47380/status` with a 2-second timeout:
- **Helper running:** all directory listings go directly to `GET /browse?path=...` — instant response.
- **Helper not running:** existing Supabase Realtime + bridge agent path is used unchanged.
- A green "Local helper" badge appears in the card header when the fast path is active.
- If the Helper crashes mid-session, the next browse call fails, `helperAvailable` is set to `false`, and the component retries via the bridge agent.

---

## Checkout state machine

```
active
  └─► checkin_queued  (user clicks Check In, stability check passes)
        └─► uploading  (file upload in progress)
              └─► verifying  (hash verification)
                    └─► complete  (done)
                    └─► error     (upload or verify failed)
                    └─► conflict  (server-side hash mismatch)
  └─► discarded  (user clicks Discard, or token expires unused)
  └─► error      (any fatal error)
```

The unique partial index on `asset_checkouts(asset_id) WHERE status IN ('active', 'checkin_queued', 'uploading', 'verifying')` enforces one active checkout per asset at a time.

---

## Root validation

The Helper requires each root mapping to have a `.pop-root.json` marker file at the root level. `rootValidator.ts` searches up 2 levels and down 1 level from the chosen folder. If the marker is found at the wrong level, it returns `too_deep` or `too_shallow` with a `suggestedPath`. This prevents users from selecting a subfolder of a mapped root (which would create path mismatches when building upload destinations).

---

## Authentication

The Helper uses two independent credential sets:

### 1. Supabase session (PopDAM account)

Used to call the `helper-api` edge function (checkout tracking, heartbeat, device registration). The user signs in with Microsoft OAuth or the email/password fallback.

**Sign-in flows:**
- On first launch (or after sign-out), the Helper's tray panel and Settings panel show **Continue with Microsoft** plus an email + password fallback.
- Microsoft sign-in opens the user's system browser, redirects back to the Helper's localhost server at `http://127.0.0.1:47380/auth/callback`, exchanges the Supabase PKCE auth code for a session, and stores the access + refresh tokens in the OS keychain via `safeStorage`.
  - ⚠️ **Do not pass a custom `state` to `/auth/v1/authorize`** (`apps/popdam-helper/src/main/oauth.ts`). Supabase GoTrue generates and stores its **own** OAuth state (keyed to a `flow_state` row) and validates it on the provider callback. If the Helper sets its own `state`, GoTrue forwards that string to Microsoft verbatim, then can't find it in its flow store on the callback and fails with **`bad_oauth_state`** ("OAuth state parameter is invalid") — landing the user on the project **Site URL** (`crm.designflow.app`, shared across the apps on this Supabase project) instead of the localhost callback. PKCE (the `code_verifier`) is what binds this flow; no caller `state` is needed. This was the v1.4.1 Microsoft-login bug, fixed in **v1.4.2** (2026-06-25).
- Email/password sign-in calls `ipc:sign-in`, which POSTs to `${supabaseUrl}/auth/v1/token?grant_type=password` with the `apikey` header set to the Supabase anon key.
- The Supabase anon key is **not hardcoded**. It is auto-discovered at sign-in time by fetching `${damUrl}/dam-config.json` (field: `supabase_anon_key`) and saved to `userData/config.json` as `supabaseAnonKey`.

**OAuth users** can use Microsoft directly in the Helper. The "Helper App Password" path remains a fallback for users who cannot use Microsoft OAuth in the desktop app. It calls `supabase.auth.updateUser({ password })`, which attaches email+password auth to the existing OAuth-linked account — same UUID, same email, OAuth continues to work on the web. No new account is created.

### 2. Synology credentials

Used as the fallback path for checked-in files when direct SMB/local copy fails. Entered once in Settings under "Synology Credentials". Stored separately from the Supabase session.

For USA/Synology mode, the Helper first writes checked-in snapshots directly through the configured local NAS folder mapping (`preferredProvider = "synology"`). Each mapping should point at that PopDAM root's actual mounted folder. For example, if the PopDAM path is `Decor/Character Licensed/foo.ai`, the `Decor` mapping should point at the local `Decor` folder, and the Helper writes `Character Licensed/foo.ai` underneath it. On Windows this can be a UNC path such as `\\edgesynology1\share\Decor`; on macOS the same SMB share must be mounted and exposed as a local path such as `/Volumes/Decor`. The write is temp-copy-then-rename so the final asset path is replaced only after the snapshot copy completes. If that local write fails, the upload queue falls back to Synology File Station using the stored Synology credentials.

## Credential storage

Both credential sets are encrypted via `safeStorage.encryptString()` (DPAPI on Windows, Keychain on macOS) and stored as base64 blobs in `userData/credentials.enc.json`. No third-party native module is used. See Known Quirks #29.

---

## Upload queue

Failed uploads are persisted to `userData/upload-queue.json` and retried with exponential backoff (up to 5 attempts, `UPLOAD_MAX_RETRIES`, over at least 5 minutes from 1.4.34, so a short network cut does not end a check-in). The queue is processed sequentially — one upload at a time, fewest attempts first, so one failing upload does not hold back the rest. Progress is reported to the renderer via `setProgressCallback`. See Known Quirks #30.

**Time limits (#2187, 1.4.33).** Every network call goes through `http.ts`; never use a bare `fetch`. An ordinary call gives up after 30 seconds. An upload has no limit on total time: it stops when nothing moves for 2 minutes, or when the file server does not confirm within 5 minutes after the last byte. It then follows the normal retry path.

**The fallback upload replaces the file in one step (#2528, 1.4.34).** It uploads under the file's own name with `overwrite`. File Station keeps the old file until the whole upload has arrived, then swaps it, so the file is never missing or half written and a repeat does no harm. Measured on the real file server on December 25, 2026: 5 replacements up to 400 MB and one cut-off upload, more than 20 million looks, never missing. Do not go back to a temporary name and a rename: File Station refuses a rename onto an existing name (error 1200).

- **Address:** `admin_config` `HELPER_SYNOLOGY_URL`, with `https://` and a name the file server's certificate covers; its short name is not covered. The name must also be reachable from the person's computer. The port is `HELPER_SYNOLOGY_PORT`, 5001 when absent.
- **Folder:** `NAS_SHARE`, sent as `synology_share`; a file's path is counted from inside it. Before 1.4.34 the Helper took the path's first folder for the shared folder, which the file server refuses (error 408), so an older Helper's fallback fails without harm.
- **Sign-in:** the password travels in the request body, never in the address. Until 1.4.33 it was in the address, and a failed fallback wrote it to that computer's Helper log and error message.

**Missing Synology credentials fail fast.** A `/credentials? not configured/i` error is not retried 5× — it's marked failed immediately and routed through the failure callback so the user is prompted at once (main opens Settings to the credentials field; see "No silent failures").

---

## SeaDrive library auto-discovery (`seafileAdapter.ts`)

SeaDrive does **not** mount a library in one fixed place. The mount root varies by OS and by the account name chosen at sign-in (Windows: `C:\seadrive\<account>\`, macOS: `~/SeaDrive/<account>/`), and within a mount a library sits under whichever category folder it's shared through: `My Libraries\<lib>`, `Shared with all\<lib>`, `Shared with me\<lib>`, or `Shared with groups\<group>\<lib>`. Non-technical users won't configure exact paths, and the location differs per machine — so the Helper **discovers** it:

- `seaDriveBaseRoots(config)` collects every plausible base mount (the configured `seaDriveRoot`, the platform default + its per-account subfolders, Windows `C:\seadrive\<account>`).
- `findLibraryDir(seaDriveFolder, config)` searches each base: the direct folder, then the known category folders, then `Shared with groups/<group>/`, then a **bounded** breadth-first fallback (depth 3, 400-node cap so a virtual drive can't hang the scan).
- The hit is cached per library in `config.seafileLibraryPaths` (keyed by the library's `seaDriveFolder` name) and re-validated on use, so later checkouts are instant.
- `resolveSeafileTarget` resolves via the discovered library dir (not a hard-coded `<root>/<library>`); if a library genuinely can't be found it throws a clear "library isn't visible in SeaDrive yet" error.

**Why checkout gates on `health.root`, not `health.available`:** `getSeafileHealth().available` is all-or-nothing (true only if *every* configured library is found). `checkoutManager` gates on the mount existing and lets `resolveSeafileTarget` verify the **specific** library the asset needs — otherwise a `Character Licensed` checkout would wrongly fail just because `Generic Decor` isn't synced. (See Known Quirks; the all-or-nothing gate was a bug, fixed 2026-06-25.)

---

Without SeaDrive: back up config.json, point seaDriveRoot at a local folder holding Generic Decor/ZZ-TEST-1198/ with a copy of the test file identical to the NAS copy, and check out with preferredProvider seafile. Then set preferredProvider to synology and map Decor to a second local folder with a pop-root.json marker, and check in. The NAS verifies an unchanged file in under a minute; an edited one triggers a re-upload after 30 minutes. Seafile syncing and real-share writes stay untested.

Evidence: docs/plans/issue-1200-03-check-in-file-fingerprints.md

<!-- kb-decision {"id":"popdam3.helper-seafile-checkin-test-testing-seafile-check-ins-without-seadrive","kind":"incident","scope":"helper-seafile-checkin-test","authority":"application","date":"2026-12-24","status":"settled","source":"docs/POPDAM_HELPER.md#seadrive-library-auto-discovery-seafileadapterts","terms":["seafile check-in test","SeaDrive stand-in","ZZ-TEST-1198","verifying","redrive"],"bindings":[],"includes":["Without SeaDrive: back up config.json, point seaDriveRoot at a local folder holding Generic Decor/ZZ-TEST-1198/ with a copy of the test file identical to the NAS copy, and check out with preferredProvider seafile. Then set preferredProvider to synology and map Decor to a second local folder with a pop-root.json marker, and check in. The NAS verifies an unchanged file in under a minute; an edited one triggers a re-upload after 30 minutes. Seafile syncing and real-share writes stay untested."],"excludes":[],"exception_to":[],"supersedes":[]} -->

On Windows, SeaDrive shows a file's full size before any content has arrived, so equal size readings never prove a download finished. Space on disk (Node stat blocks times 512) reaches the size only when the download completes, and a first read or a copy waits for the whole file. ensureHydrated uses the disk check on Windows only; a Mac was not measured and keeps the readings.

Evidence: apps/popdam-helper/src/main/seafileAdapter.hydration.vitest.ts

<!-- kb-decision {"id":"popdam3.helper-seadrive-download-state-seadrive-download-state","kind":"incident","scope":"helper-seadrive-download-state","authority":"application","date":"2026-12-25","status":"settled","source":"docs/POPDAM_HELPER.md#seadrive-library-auto-discovery-seafileadapterts","terms":["SeaDrive placeholder size","ensureHydrated","space on disk","half-downloaded file"],"bindings":[],"includes":["On Windows, SeaDrive shows a file's full size before any content has arrived, so equal size readings never prove a download finished. Space on disk (Node stat blocks times 512) reaches the size only when the download completes, and a first read or a copy waits for the whole file. ensureHydrated uses the disk check on Windows only; a Mac was not measured and keeps the readings."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Edit tracking, reminders & quit guard

The risk this addresses: a designer edits a checked-out file for hours and never realizes it isn't on the server (check-in is **explicit** — closing the editor does nothing on its own).

- **Edit detection.** The file watcher (`checkoutManager.watchFile`) watches the checkout's workspace **directory** (depth 0, `atomic: true`), *not* the single file, so editors that save via atomic rename-replace (Illustrator/Photoshop write a temp file then rename over the original) register as a normal **edit** rather than being misread as "file deleted." A real `unlink` is re-confirmed after a 2.5 s delay before the checkout is flagged `error`.
- A save sets `editedSinceCheckout` + `lastEditedAt` on the in-memory `CheckoutRecord`. On restart these are inferred from the workspace file's mtime vs the checkout time.
- **Hourly reminder** (`main.ts` `remindStaleCheckouts`, checked every 10 min): fires a desktop notification only for `active` checkouts that are **edited but not checked in** and whose last edit is >60 min old (re-nags hourly). Untouched checkouts are never nagged — nothing to lose.
- **Quit guard** (`before-quit`): if files are still checked out, quitting is intercepted with a confirm dialog; the wording escalates when any file is edited/uploading/verifying/error ("edits that are NOT on the server yet").
- The tray popup shows an **"Edited — not checked in"** badge distinct from "Checked out".

---

## No silent failures

Failure paths that could otherwise strand a user are surfaced; only self-healing best-effort operations stay quiet (logged). Centralized in `tray.showNotification`.

- **Checkout failure** (`protocol.handleDeepLink`): releases the just-created server lock (so the asset isn't orphaned "checked out") **and** shows a notification with the real reason — never a silent "no files checked out".
- **Permanent upload failure** (`uploadQueue` → `setFailedCallback`): marks the checkout `error`, opens the popup, fires a notification, **and** pops a modal dialog ("Check-in failed — file NOT saved to the server"). For missing Synology credentials it instead opens Settings to the credentials field (highlighted).
- **Proactive startup check** (`warnIfSeaDriveLibrariesMissing`): on the Seafile/WFH path, if SeaDrive isn't found at all — or none of the configured libraries are visible — the user is notified at launch, not only when a checkout fails. (Only warns when *nothing* is found; a user may legitimately have access to just some libraries — Settings shows the per-library breakdown.)
- **Intentionally quiet** (logged only): heartbeat, the optional Seafile `obj_id` lookup, startup checkout-list load, config-save errors. All failures are in the log regardless: `%APPDATA%\popdam-helper\logs\main.log` (Windows) / `~/Library/Logs/popdam-helper/main.log` (macOS).

---

## Photoshop integration (`resources/photoshop-plugin/`)

Optional. Lets Photoshop tell the Helper when a checked-out file is **closed**, so the Helper can offer to check it in immediately. **Photoshop-only** — Illustrator exposes no document-close event to plugins, so it is intentionally not supported.

- **Plugin** (UXP, `resources/photoshop-plugin/`, ships in the installer via `extraResources`): keeps a live map of open `documentID → file path` (refreshed on open/select/save), listens for the `close` event, and POSTs `{ event: "documentClosed", path }` to the Helper at `http://127.0.0.1:47380/editor-event`. Requires PS 23.0+ and declares `network` permission for `http://127.0.0.1:47380`.
- **Helper side:** `localServer` accepts `POST /editor-event` → `setEditorEventCallback`. `main` looks up the active checkout by workspace path (`findCheckoutByWorkspacePath`); if it's `active` **and** edited, it pops a "Check it in now?" dialog and runs `checkin()` on confirm. A `ping` event (empty path) is a no-op used by the panel to show connection status.
- **Install (pilot):** the plugin is **unsigned**, so it can't go through Creative Cloud — load it with Adobe's **UXP Developer Tool** pointed at the bundled `manifest.json`. Settings → "Reveal Photoshop plugin folder" opens the location; full steps in `resources/photoshop-plugin/README.md`. A fully silent auto-install isn't possible for an unsigned UXP plugin.
- **Status:** Helper-side endpoint + wiring are verified by typecheck; the plugin's PS event behavior needs on-device testing (no Photoshop in CI). Introduced Helper v1.4.8.

---

## Build and distribution

See `docs/deployment.md` ("POP DAM Helper (Electron)" / "Bridge Agent Deployment" sections) for the full CI/build/distribution workflow.

Quick reference:
```bash
npm run build          # electron-vite production build → out/
npm run dist:win       # build + electron-builder --win --x64
npm run dist:mac       # build + electron-builder --mac
npm run typecheck      # tsc --noEmit on both tsconfigs
npm run lint           # eslint src --config ../../eslint.config.js
```

**Lint uses the repo-root `eslint.config.js`, not a helper-local config.** The
helper has no `eslint.config.*` of its own and must not grow one: it previously
carried an unused `@electron-toolkit/eslint-config-ts` devDependency that
installed a second ESLint (v10) into `apps/popdam-helper/node_modules`, which
crashed with `scopeManager.addGlobals is not a function` against the root's
ESLint 9. That dep was removed 2026-07-29. If lint ever crashes there again,
check for a duplicate `eslint` in the helper's `node_modules` before touching
rules. `npm run lint` at the repo root also covers `apps/popdam-helper/src`.

---

## Runtime and oldest supported computers (#2186)

The Helper runs on **Electron 45** (from 1.4.31), which gets security fixes until April 27, 2027; Electron supports only its three newest versions. Builds use Node 24, the version Electron 45 carries, in `publish-popdam-helper.yml`, `popdam-helper-installer-test.yml` and the `helper-typecheck` job in `ci.yml`. Keep the three the same.

- **Computers:** Windows 10 or later; a Mac needs macOS 13 or later. The server record holds no system version.
- **Before Electron 46:** `credentials.ts` uses `safeStorage` methods that 46 removes. Move it to the `...Async` ones; they read what is already stored.
- **Mac notifications:** since Electron 42, macOS refuses notifications from an unsigned app. `showNotification` in `tray.ts` then shows the same text through macOS's script tool.
- **Package updates:** `npm audit fix` can quietly install an older `electron-updater`. Check that its version did not go down.
- **Accepted audit exception (December 24, 2026):** `tar` 7 inside `electron-builder` 26 is rated high. It only unpacks electron-builder's own downloads on the build machine and is not in the installers. electron-builder 27 uses the fixed `tar` 8; move to it once it is released, and remove this line.
- **Weekly check:** `.github/workflows/check-runtime-support.yml` runs `scripts/check-runtime-support.mjs` every Monday against `endoflife.date` and keeps one open issue when any Node or Electron version in the repository is ended or within 60 days of end-of-life. It is advisory and never blocks a merge.

## Auto-update

The `publish` block in `electron-builder.yml` points to the GitHub release and `main.ts` calls `autoUpdater.checkForUpdatesAndNotify()` after app startup. The updater path uses **`electron-updater`, which only supports the NSIS (Windows) / DMG (macOS) targets** — do **not** switch the Windows target to MSI to solve install/uninstall issues, it would break auto-update.

### How a Windows update goes in, and what happens when it cannot (#2313, 1.4.30)

Our installer rules are in `apps/popdam-helper/build/installer.nsh`; electron-builder includes that file by itself.

- **The cause of the stopped updates.** electron-builder's own "is the app running?" check starts `%SYSTEMROOT%\System32\cmd.exe` through `nsExec`, which does not expand `%SYSTEMROOT%`. The check always errored and was read as "not running". The old version's uninstaller then had about 8 seconds, and a Helper on a busy computer needs 15 to 45 to close. The failed installer showed a message box even in silent mode, never reopened the Helper, and blocked every later update.
- **Now.** The installer looks at the program file itself, waits up to 20 seconds, then closes every Helper process and waits up to 60 more.
- **If an update still cannot go in,** the old files are put back and the Helper reopens with `--update-failed`: it says so and tries again after 30 minutes. A version before 1.4.30 does not know that flag, so it is reopened without access to the update page until its next start; otherwise it would start the same update at once, forever.
- These rules run from the **new** installer, so they already protect the step from 1.4.29.
- **Installers up to 1.4.30 can crash on a computer without a Helper** (exit code 3221225477, nothing installed, about 1 try in 4). electron-builder 24 read past the end of the text that names the programs folder. Updates skip that step, because the folder is already on record: none of 105 test updates with those installers crashed. electron-builder 26 fixed it, so 1.4.31 and later are safe ([issue 2370](https://github.com/u2giants/popdam3/issues/2370)).
- **Macs do not update themselves.** The Mac files are unsigned disk images; a Mac stays on its version until someone installs the new one by hand.
- **A Mac asks once after a new version is installed by hand:** macOS wants permission for the unsigned new version to read the key to the saved sign-in ("popdam-helper Safe Storage"). The Helper stays closed until it is answered. Choose Always Allow. Seen on GitHub's Mac; what follows the answer is not tested.

electron-builder's own running-app check for the Windows installer always errored and was read as not running, so an update could stop halfway and leave the Helper closed; the Helper's own installer rules in build/installer.nsh now close it and reopen the old version if the update cannot go in.

Evidence: apps/popdam-helper/build/installer.nsh

<!-- kb-decision {"id":"popdam3.helper-self-update-helper-self-update-failures","kind":"incident","scope":"helper-self-update","authority":"application","date":"2026-12-25","status":"settled","source":"docs/POPDAM_HELPER.md#how-a-windows-update-goes-in-and-what-happens-when-it-cannot-2313-1430","terms":["helper self-update","update stops halfway","helper stays closed","nsExec SYSTEMROOT"],"bindings":[],"includes":["electron-builder's own running-app check for the Windows installer always errored and was read as not running, so an update could stop halfway and leave the Helper closed; the Helper's own installer rules in build/installer.nsh now close it and reopen the old version if the update cannot go in."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### Testing the installers without publishing

`.github/workflows/popdam-helper-installer-test.yml` runs on every pull request that touches the Helper and publishes nothing. It installs the packaged Helper on Windows, an Apple Mac and an Intel Mac against a stand-in server and does sign-in, settings, saved credentials, upload list, a web link, check-out and check-in. On Windows it repeats the real update from the published versions staff may have, including a busy computer, two Helpers, a file in use and an update that cannot go in. It is advisory. Read its result before merging: the merge publishes to staff. **Since December 25, 2026 the Apple Mac job always fails** with "macOS password access blocked verification", because nobody on GitHub's Mac can answer the question described above, and the Intel Mac job is then skipped. That error alone says nothing about your change ([issue 2186](https://github.com/u2giants/popdam3/issues/2186)). After a release, start it by hand (`gh workflow run popdam-helper-installer-test.yml`): the kept versions then update themselves from the real release.

### Going back to an earlier version

1. Every version kept for going back has its own GitHub release, such as [popdam-helper-v1.4.29](https://github.com/u2giants/popdam3/releases/tag/popdam-helper-v1.4.29). Before replacing a version staff use, copy its files to such a release, marked as a prerelease so it never becomes the repository's "latest".
2. **One computer:** run that release's installer over the installed Helper, without uninstalling first: 1.4.30 and older can crash on a computer without one. Sign-in, settings and the upload list stay. The Helper updates itself again at its next start, so do step 3 as well if the new version is bad.
3. **Everyone:** revert the change on `main` and raise the version number, for example 1.4.32 with the old code. The Helper never installs a lower version by itself, so putting the old files back on `popdam-helper-latest` only stops further computers from updating.

**Code signing is permanently abandoned — installers stay unsigned forever** (user decision, 2026-06-25). The Apple Developer **Account Holder** cert hurdle (plus a separate Windows OV/EV cert) is too high to justify, so the first-launch Gatekeeper ("right-click → Open") / SmartScreen ("More info → Run anyway") warnings are the **accepted permanent UX**, not pending work. The CI signing wiring (`CSC_LINK`/`CSC_KEY_PASSWORD` + `APPLE_*`) is left dormant only so a future maintainer could revive it. For reference if it ever is (not planned):

| Platform | Requirement | Cost |
|----------|-------------|------|
| macOS | Apple Developer account + notarization | $99/yr |
| Windows (OV cert) | Auto-update works; SmartScreen warns on every install | ~$60–$150/yr (e.g. Certum) |
| Windows (EV cert) | No SmartScreen warning, silent updates | ~$300–$500/yr |

Because installs are unsigned, users may see OS trust warnings and should be prepared to download/reinstall manually from GitHub Releases if auto-update is ever blocked by OS trust policy. See `HANDOFF.md` §5.3.

### Windows uninstall — "NSIS Error: Error launching installer" (Fixed 2026-06-25)

The NSIS uninstaller copies itself to `%TEMP%` and relaunches that copy to delete its own folder; "Error launching installer" means that relaunch failed. A CI bug caused this 100% of the time: the Windows job cached `~\AppData\Local\electron-builder\Cache` — the NSIS **toolchain** that stamps the (un)installer — so a corrupted cache entry shipped a broken uninstaller on every build. Fixed by caching only the immutable Electron binary download, never the toolchain (commit `d7a1133`). **Never cache the electron-builder toolchain dir in CI.** Full writeup + the second possible cause of this error (Windows blocking the unsigned temp copy, which only signing fixes — not relevant here): `docs/KNOWN_QUIRKS.md` #54. To recover an affected machine, just reinstall over the top — the corrected installer writes a fresh, working uninstaller; no manual file deletion needed.
