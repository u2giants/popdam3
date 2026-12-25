/**
 * Tests the packaged Helper on a throwaway GitHub machine (popdam-helper-installer-test.yml).
 *
 *   node scripts/installer-test.cjs features <program>
 *   node scripts/installer-test.cjs update <old dir> <new dir> <next dir> [repeats|cases]
 *
 *   node scripts/installer-test.cjs live <old dir> <dir with the published latest.yml>
 *   node scripts/installer-test.cjs mac-reinstall <program> <old .app> <new .app>
 *
 * "features" signs in, saves settings, checks a file out and in, and restarts.
 * "update" (Windows) repeats the real self-update from the published old version,
 * including the ways it has failed before (#2313).
 * "live" (Windows) lets the old version update itself five times from the real release.
 * "mac-reinstall" puts the new version over a signed-in old one, as staff do by hand.
 *
 * The Helper runs unmodified. The PopDAM server is a stand-in on this machine, and
 * for "update" so is github.com, through the hosts file and a local certificate.
 * That, and using the default profile, is why it refuses to run anywhere else.
 */
const { spawn, spawnSync, execFileSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const https = require("https");
const os = require("os");
const path = require("path");

if (process.env.GITHUB_ACTIONS !== "true") {
  console.error("This replaces the installed Helper and its profile. It only runs on GitHub's machines.");
  process.exit(1);
}

const [mode, ...given] = process.argv.slice(2);
const args = given.map((a) => (fs.existsSync(a) ? path.resolve(a) : a));
const WIN = process.platform === "win32";
const TMP = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), "helper-test-"));
const DAM_PORT = 47391;
const DEBUG_PORT = 47392;
const DAM_URL = `http://127.0.0.1:${DAM_PORT}`;
const SETUP = "POP-DAM-Helper-Windows-Setup.exe";
const INSTALL_DIR = WIN ? path.join(process.env.LOCALAPPDATA, "Programs", "popdam-helper") : "";
const EXE = WIN ? path.join(INSTALL_DIR, "popdam-helper.exe") : args[0];
const LOG_DIR = WIN
  ? path.join(process.env.APPDATA, "POP DAM Helper", "Logs")
  : path.join(os.homedir(), "Library", "Application Support", "POP DAM Helper", "Logs");
const NAS = path.join(TMP, "nas", "TestRoot");
const ART = "Folder/ZZ-TEST.ai";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function until(what, seconds, check) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out after ${seconds}s: ${what}`);
    await sleep(300);
  }
}

function assert(ok, what) {
  if (!ok) throw new Error(what);
  say("  ok:", what);
}

// ── Stand-in PopDAM server ────────────────────────────────────────────────────

const checkouts = new Map();
const jwt = () => {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "none" })}.${part({ sub: "test-user", email: "tester@example.test", exp: 4102444800 })}.x`;
};
const roots = [{ root_id: "TestRoot", display_name: "Test Root", server_path: "/TestRoot" }];
const asset = { id: "asset-1", filename: path.basename(ART), relative_path: `TestRoot/${ART}` };

function damReply(route, body) {
  switch (route) {
    case "/auth/v1/token":
      return { access_token: jwt(), refresh_token: "test-refresh" };
    case "/register-device":
      return { ok: true, device_id: "test-device" };
    case "/config":
      return { ok: true, dam_url: null, synology_url: null, synology_port: "5001", root_mappings: roots };
    case "/checkouts/open":
      return { ok: true, checkouts: [...checkouts.values()] };
    case "/checkouts/start": {
      const id = `checkout-${body.token}`;
      checkouts.set(id, {
        id,
        status: "active",
        checked_out_at: new Date().toISOString(),
        source_hash: "",
        source_size: 0,
        assets: asset,
      });
      return {
        ok: true,
        checkout_id: id,
        asset: { asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path, expected_hash: null, expected_size: null },
        root_mappings: roots,
        open_after_checkout: false,
      };
    }
    case "/checkouts/prepare-checkin":
      return {
        ok: true,
        checkout_id: body.checkout_id,
        upload_instructions: {
          method: "smb_local",
          synology_url: null,
          synology_port: "5001",
          relative_path: asset.relative_path,
          filename: asset.filename,
          temp_suffix: ".popdam-tmp",
        },
      };
    case "/checkouts/complete-checkin":
      checkouts.delete(body.checkout_id);
      return { ok: true, status: "complete" };
    default:
      return { ok: true };
  }
}

function startDam() {
  return new Promise((ready) => {
    http
      .createServer((req, res) => {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          const route = req.url.split("?")[0].replace("/functions/v1/helper-api", "");
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(damReply(route, raw ? JSON.parse(raw) : {})));
        });
      })
      .listen(DAM_PORT, "127.0.0.1", ready);
  });
}

// ── Stand-in github.com download page ─────────────────────────────────────────

let feedDir = null; // null = no update offered
let feedHits = 0;

function startFeed() {
  const pfx = path.join(TMP, "github.pfx");
  powershell(`
    $c = New-SelfSignedCertificate -DnsName github.com -CertStoreLocation Cert:\\LocalMachine\\My
    $p = ConvertTo-SecureString test -AsPlainText -Force
    Export-PfxCertificate -Cert $c -FilePath '${pfx}' -Password $p | Out-Null
    Import-PfxCertificate -FilePath '${pfx}' -CertStoreLocation Cert:\\LocalMachine\\Root -Password $p | Out-Null
    Add-Content "$env:SystemRoot\\System32\\drivers\\etc\\hosts" "\`r\`n127.0.0.1 github.com"
    ipconfig /flushdns | Out-Null`);
  return new Promise((ready) => {
    https
      .createServer({ pfx: fs.readFileSync(pfx), passphrase: "test" }, (req, res) => {
        const name = path.basename(req.url.split("?")[0]);
        const file = feedDir && path.join(feedDir, name);
        if (name === "latest.yml" && file) feedHits++;
        if (!file || !fs.existsSync(file)) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("content-length", fs.statSync(file).size);
        fs.createReadStream(file).pipe(res);
      })
      .listen(443, "127.0.0.1", ready);
  });
}

// ── The computer ──────────────────────────────────────────────────────────────

function powershell(script) {
  return execFileSync("powershell", ["-NoProfile", "-Command", `$ErrorActionPreference='Stop';${script}`], {
    encoding: "utf8",
  }).trim();
}

function running(image) {
  if (!WIN) return spawnSync("pgrep", ["-f", EXE]).status === 0;
  const list = spawnSync("tasklist", ["/NH", "/FO", "CSV", "/FI", `IMAGENAME eq ${image}`], { encoding: "utf8" });
  return list.stdout.toLowerCase().includes(image.toLowerCase());
}

async function stopHelper() {
  if (WIN) spawnSync("taskkill", ["/F", "/T", "/IM", "popdam-helper.exe"]);
  else spawnSync("pkill", ["-f", EXE]);
  await until("the Helper closes", 60, () => !running("popdam-helper.exe"));
}

function startHelper(...extra) {
  const child = spawn(EXE, extra, { detached: true, stdio: "ignore", cwd: TMP });
  child.on("error", (e) => say("  could not start the Helper:", e.message));
  child.unref();
}

/** The Helper's own status page: its version, or null while it is closed. */
function helperVersion() {
  return new Promise((done) => {
    const req = http.get(
      { host: "127.0.0.1", port: 47380, path: "/status", timeout: 3000, headers: { Origin: "https://dam.designflow.app" } },
      (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          try {
            done(JSON.parse(raw).version || null);
          } catch {
            done(null);
          }
        });
      },
    );
    req.on("error", () => done(null));
    req.on("timeout", () => req.destroy());
  });
}

const uninstallKey = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*";
const installedVersion = () =>
  powershell(
    `(Get-ItemProperty '${uninstallKey}' -ErrorAction SilentlyContinue | Where-Object { $_.UninstallString -like '*popdam-helper*' } | Select-Object -First 1).DisplayVersion`,
  );

const packageVersion = (dir) => /^version: (.+)$/m.exec(fs.readFileSync(path.join(dir, "latest.yml"), "utf8"))[1].trim();

function helperLog() {
  if (!fs.existsSync(LOG_DIR)) return "";
  return fs
    .readdirSync(LOG_DIR)
    .sort()
    .map((f) => fs.readFileSync(path.join(LOG_DIR, f), "utf8"))
    .join("");
}

/** Its last lines, without the stack traces. */
const recentLog = (from, lines) =>
  helperLog().slice(from).split("\n").filter((l) => /^\d{4}-/.test(l)).slice(-lines).join("\n");

/** Open a popdam:// link the way a web page does. */
function openLink(url) {
  if (WIN) powershell(`Start-Process '${url}'`);
  else execFileSync("open", [url]);
}

/** Run code in the Helper's own window, through the same calls its buttons use. */
async function inWindow(expression) {
  const page = await until("the Helper window", 60, async () => {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json();
      return pages.find((p) => p.type === "page" && p.url.startsWith("file:"));
    } catch {
      return null;
    }
  });
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, bad) => {
    ws.onopen = ok;
    ws.onerror = () => bad(new Error("Could not reach the Helper window"));
  });
  const reply = await new Promise((done) => {
    ws.onmessage = (m) => done(JSON.parse(m.data));
    ws.send(
      JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }),
    );
  });
  ws.close();
  if (reply.error || reply.result.exceptionDetails) throw new Error(JSON.stringify(reply));
  return reply.result.result.value;
}

async function call(name, ...params) {
  await until("the window is ready", 30, () => inWindow(`typeof window.popdam === "object"`));
  const reply = await inWindow(`window.popdam.${name}(${params.map((p) => JSON.stringify(p)).join(",")})`);
  if (!reply || !reply.ok) throw new Error(`${name} failed: ${JSON.stringify(reply)}`);
  return reply.data;
}

async function openWithWindow() {
  startHelper(`--remote-debugging-port=${DEBUG_PORT}`);
  await until("the Helper starts", 90, helperVersion);
  startHelper("popdam://open"); // shows the window of the Helper that is already open
}

// ── What staff do ─────────────────────────────────────────────────────────────

const contains = (file, text) => fs.existsSync(file) && fs.readFileSync(file, "utf8").includes(text);

function testProfile() {
  const base = WIN ? process.env.APPDATA : path.join(os.homedir(), "Library", "Application Support");
  return fs.readdirSync(base).map((d) => path.join(base, d)).find((d) => contains(path.join(d, "config.json"), DAM_URL));
}

async function setUp() {
  fs.mkdirSync(path.join(NAS, "Folder"), { recursive: true });
  fs.writeFileSync(path.join(NAS, "pop-root.json"), JSON.stringify({ type: "pop-root", root_id: "TestRoot" }));
  fs.writeFileSync(path.join(NAS, ART), "first version");
  await openWithWindow();
  await call("saveConfig", {
    supabaseUrl: DAM_URL,
    workspacePath: path.join(TMP, "workspace"),
    preferredProvider: "synology",
    rootMappings: [{ root_id: "TestRoot", display_name: "Test Root", local_path: NAS, marker_verified: true }],
  });
  await call("signIn", "tester@example.test", "not-a-real-password");
  await call("saveSynologyCredentials", { username: "test-user", password: "not-a-real-password" });
  const profile = testProfile();
  // The browser engine writes its new key to disk some seconds after first use.
  if (WIN) await until("the key for saved sign-ins is on disk", 60, () => contains(path.join(profile, "Local State"), "encrypted_key"));
  await stopHelper();

  // One old failed upload, to see that the upload list is kept.
  fs.writeFileSync(
    path.join(profile, "upload-queue.json"),
    JSON.stringify([{ checkoutId: "old-upload", snapshotPath: path.join(TMP, "gone"), relativePath: asset.relative_path, status: "failed", retryCount: 5 }]),
  );
}

async function checkSaved() {
  const auth = await call("getAuthState");
  assert(auth.loggedIn && auth.email === "tester@example.test", "still signed in");
  assert(await call("hasSynologyCredentials"), "saved credentials can still be read");
  const config = await call("getConfig");
  assert(config.supabaseUrl === DAM_URL && config.rootMappings[0].local_path === NAS, "settings kept");
  const { uploadJobs, queueError } = await call("getCheckouts");
  assert(!queueError && uploadJobs.some((j) => j.checkoutId === "old-upload"), "upload list kept");
}

const active = async () => (await call("getCheckouts")).checkouts;

async function checkOut(token) {
  openLink(`popdam://checkout?token=${token}`);
  const [co] = await until("the check-out from a web link", 60, async () => {
    const list = await active();
    return list.length && list[0].status === "active" && fs.existsSync(list[0].workspacePath) && list;
  });
  assert(fs.readFileSync(co.workspacePath, "utf8") === fs.readFileSync(path.join(NAS, ART), "utf8"), "checked out through a web link");
  return co;
}

async function checkIn(co, text) {
  fs.writeFileSync(co.workspacePath, text);
  await call("checkin", co.id);
  await until("the checked-in file arrives", 90, () => fs.readFileSync(path.join(NAS, ART), "utf8") === text);
  await until("the server closes the check-out", 30, () => !checkouts.has(co.id));
  assert(true, "checked in; the edited file reached the server folder");
}

async function features() {
  await setUp();
  await openWithWindow();
  await checkSaved();
  const co = await checkOut("a1");
  await checkIn(co, `edited on ${process.platform} ${process.arch}`);
  // A broken link makes the Helper show a desktop notification.
  openLink("popdam://checkout");
  await until("the broken link is refused", 30, () => helperLog().includes("checkout link missing token"));
  if (!WIN) await until("the notification appears", 30, () => helperLog().includes("Notification shown through macOS: Check out failed"));
  assert(!helperLog().includes("Could not show notification"), "a broken link is refused with a notification");
  await stopHelper();
}

async function macReinstall([program, oldApp, newApp]) {
  const installed = program.slice(0, program.indexOf(".app/") + 4);
  const put = (from) => {
    fs.rmSync(installed, { recursive: true, force: true });
    execFileSync("cp", ["-R", from, installed]);
  };
  // Start as a Mac that never had the Helper.
  if (testProfile()) fs.rmSync(testProfile(), { recursive: true });
  for (const name of ["popdam-helper", "POP DAM Helper"]) {
    const gone = spawnSync("security", ["delete-generic-password", "-s", `${name} Safe Storage`]).status === 0;
    if (gone) say(`  removed the saved-password key "${name} Safe Storage"`);
  }
  put(oldApp);
  await setUp();
  await openWithWindow();
  await checkSaved();
  await stopHelper();
  put(newApp);
  startHelper(`--remote-debugging-port=${DEBUG_PORT}`);
  const asked = () => spawnSync("pgrep", ["-x", "SecurityAgent"]).status === 0;
  await until("the Helper starts, or macOS asks a question", 90, async () => (await helperVersion()) || asked());
  await sleep(3000);
  if (!(await helperVersion())) {
    spawnSync("pkill", ["-9", "-f", installed]); // it cannot close while it waits for the answer
    throw new Error("macOS password access blocked verification of sign-in, saved uploads and editing after reinstall");
  }
  startHelper("popdam://open");
  say("  now on", await helperVersion());
  await checkSaved();
  await checkIn(await checkOut("c1"), "edited after the reinstall");
  await stopHelper();
}

// ── Self-update (Windows) ─────────────────────────────────────────────────────

async function install(dir) {
  feedDir = null;
  for (let attempt = 1; ; attempt++) {
    await stopHelper();
    const start = Date.now();
    const done = spawnSync(path.join(dir, SETUP), ["/S"], { timeout: 120000 });
    const seconds = Math.round((Date.now() - start) / 1000);
    await sleep(2000);
    await stopHelper();
    const version = installedVersion();
    if (done.status === 0 && version === packageVersion(dir)) return;
    const problem = `Test setup: ${packageVersion(dir)} did not install (exit ${done.status}, ${done.error || "no start error"}, ${seconds}s, now "${version}")`;
    say("  " + problem);
    // What Windows wrote down about a crash: the faulting module and address.
    say("  " + spawnSync("powershell", ["-NoProfile", "-Command",
      "Start-Sleep 5; Get-WinEvent -FilterHashtable @{LogName='Application';Id=1000,1001;StartTime=(Get-Date).AddMinutes(-3)} -EA 0 | % Message",
    ]).stdout);
    if (attempt === 2) throw new Error(problem);
  }
}

let holder = null;

/** Keep one of the installed files in use, as a virus scanner does. */
async function holdFile(seconds) {
  const file = path.join(INSTALL_DIR, "resources", "app.asar");
  const child = spawn("powershell", [
    "-NoProfile",
    "-Command",
    `$f=[IO.File]::Open('${file}','Open','Read','ReadWrite');'held';Start-Sleep ${seconds}`,
  ]);
  await new Promise((r) => child.stdout.once("data", r));
  holder = child;
  return child;
}

async function updated(dir, seconds = 240) {
  await until(`${packageVersion(dir)} is installed and open`, seconds, async () =>
    !running(SETUP) && installedVersion() === packageVersion(dir) && (await helperVersion()),
  );
}

function burnCpu() {
  const spin = os.cpus().concat(os.cpus()).map(() => spawn(process.execPath, ["-e", "for(;;);"], { stdio: "ignore" }));
  return () => spin.forEach((p) => p.kill());
}

async function update([oldDir, newDir, nextDir, only]) {
  await startFeed();
  const oldV = packageVersion(oldDir);
  const newV = packageVersion(newDir);
  const nextV = packageVersion(nextDir);
  const results = [];
  let part = "cases";
  const scenario = async (name, run) => {
    if (only && only !== part) return;
    say(`== ${name}`);
    const from = helperLog().length;
    const start = Date.now();
    let error = "";
    try {
      await run();
    } catch (e) {
      error = e.message;
      say("  FAILED:", error);
      say(`  installed ${installedVersion()}, open ${await helperVersion()}, installer running ${running(SETUP)}`);
      console.log(recentLog(from, 25));
    }
    if (holder) holder.kill();
    holder = null;
    spawnSync("taskkill", ["/F", "/IM", SETUP]);
    spawnSync("taskkill", ["/F", "/IM", "old-uninstaller.exe"]);
    results.push({ name, seconds: Math.round((Date.now() - start) / 1000), result: error || "ok" });
  };

  await scenario(`${oldV} -> ${newV}: held while checked out, everything kept`, async () => {
    await install(oldDir);
    await setUp();
    await openWithWindow();
    await checkSaved();
    const co = await checkOut("b1");
    await stopHelper();
    feedDir = newDir;
    const from = helperLog().length;
    await openWithWindow();
    await until("the update waits", 120, () => helperLog().slice(from).includes("waiting for checkouts to finish"));
    await sleep(10000);
    assert(installedVersion() === oldV && (await helperVersion()) === oldV, "update held while a file is checked out");
    await checkIn(co, "edited before the update");
    await updated(newDir);
    assert(true, "updated by itself after the check-in and opened again");
    await stopHelper();
    await openWithWindow();
    await checkSaved();
    await checkIn(await checkOut("b2"), "edited after the update");
  });

  part = "repeats";
  for (let i = 1; i <= 8; i++) {
    const busy = i > 4;
    await scenario(`${oldV} -> ${newV}: repeat ${i}${busy ? ", busy computer" : ""}`, async () => {
      await install(oldDir);
      feedDir = newDir;
      const rest = busy ? burnCpu() : () => {};
      try {
        startHelper();
        await updated(newDir);
      } finally {
        rest();
      }
    });
  }

  for (let i = 1; i <= 2; i++) {
    await scenario(`${oldV} -> ${newV}: a second Helper open ${i}`, async () => {
      await install(oldDir);
      startHelper(`--user-data-dir=${path.join(TMP, "second")}`, "--proxy-server=127.0.0.1:9");
      await sleep(4000);
      feedDir = newDir;
      startHelper();
      await updated(newDir);
    });
  }

  part = "cases";
  // Only installers up to 1.4.29 leave a message open.
  if (oldV === "1.4.29") await scenario(`${oldV} -> ${newV}: after an older failed update left its message open`, async () => {
    await install(oldDir);
    const hold = await holdFile(600);
    spawn(path.join(oldDir, SETUP), ["--updated", "/S"], { detached: true, stdio: "ignore" }).unref();
    await sleep(25000);
    hold.kill();
    assert(running(SETUP), "the older installer is stuck, as it was for staff");
    feedDir = newDir;
    startHelper();
    await updated(newDir);
  });

  await scenario(`${oldV} -> ${newV}: a file in use for 12 seconds`, async () => {
    await install(oldDir);
    feedDir = newDir;
    await holdFile(12);
    startHelper();
    // Goes in, or fails cleanly with the old version open again.
    await until("the installer runs", 120, () => running(SETUP));
    await until("the installer finishes", 180, () => !running(SETUP));
    await until("the Helper is open again", 60, helperVersion);
    say("  now on", installedVersion());
  });

  await scenario(`${oldV} -> ${newV}: update impossible, ${oldV} keeps working`, async () => {
    await install(oldDir);
    feedDir = newDir;
    feedHits = 0;
    const hold = await holdFile(900);
    const from = helperLog().length;
    startHelper();
    await until("the installer runs", 120, () => running(SETUP));
    await until("the installer gives up", 180, () => !running(SETUP));
    await until("the Helper is open again", 60, helperVersion);
    if (oldV === "1.4.29") {
      const hits = feedHits;
      await sleep(30000);
      assert(feedHits === hits, "it does not start the same update again");
    } else {
      // 1.4.30 checks immediately and delays only the installation.
      await until("it waits before trying again", 120, () => helperLog().slice(from).includes("waiting before the next try"));
    }
    assert((await helperVersion()) === oldV && !running(SETUP), `${oldV} is open and working`);
    hold.kill();
    // The next start of the Helper tries again and succeeds.
    await stopHelper();
    startHelper();
    await updated(newDir);
  });

  await scenario(`${newV} -> ${nextV}: update impossible, then the next one works`, async () => {
    await install(newDir);
    feedDir = nextDir;
    const hold = await holdFile(900);
    const from = helperLog().length;
    startHelper();
    await until("the installer runs", 120, () => running(SETUP));
    await until("the installer gives up", 180, () => !running(SETUP));
    await until("the Helper says so", 60, () => helperLog().slice(from).includes("The last update did not install"));
    await until("it waits before trying again", 120, () => helperLog().slice(from).includes("waiting before the next try"));
    assert((await helperVersion()) && installedVersion() === newV, `${newV} is open and working`);
    hold.kill();
    await stopHelper();
    startHelper();
    await updated(nextDir);
  });

  await scenario(`Back to ${oldV} by its installer`, async () => {
    await install(newDir);
    startHelper();
    await until("the Helper starts", 90, helperVersion);
    const back = spawnSync(path.join(oldDir, SETUP), ["/S"], { timeout: 180000 });
    assert(back.status === 0 && installedVersion() === oldV, `${oldV} installed over ${newV} while the Helper was open`);
    await stopHelper();
    await openWithWindow();
    await checkSaved();
  });

  console.table(results);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      ["| Self-update check | Seconds | Result |", "|---|---|---|", ...results.map((r) => `| ${r.name} | ${r.seconds} | ${r.result} |`), ""].join("\n"),
    );
  }
  if (results.some((r) => r.result !== "ok")) throw new Error("Some self-update checks failed");
}

async function live([oldDir, liveDir]) {
  if (packageVersion(oldDir) === packageVersion(liveDir)) throw new Error("The old version is the published one: nothing to test");
  // Keep the real release out of reach until the Helper is signed in, or it updates in the middle of that.
  const hosts = path.join(process.env.SystemRoot, "System32", "drivers", "etc", "hosts");
  const realHosts = fs.readFileSync(hosts);
  fs.appendFileSync(hosts, "\r\n127.0.0.1 github.com\r\n");
  await install(oldDir);
  await setUp();
  await stopHelper();
  assert(installedVersion() === packageVersion(oldDir), `signed in on ${installedVersion()}`);
  fs.writeFileSync(hosts, realHosts);
  for (let i = 1; i <= 5; i++) {
    if (i > 1) await install(oldDir);
    assert(installedVersion() === packageVersion(oldDir), `${installedVersion()} is installed`);
    const start = Date.now();
    startHelper();
    await updated(liveDir);
    assert(true, `${packageVersion(oldDir)} -> ${installedVersion()} from the real release, ${i} of 5, ${Math.round((Date.now() - start) / 1000)}s`);
  }
  await stopHelper();
  await openWithWindow();
  await checkSaved();
}

(async () => {
  await startDam();
  if (mode === "features") await features();
  else if (mode === "live" && WIN) await live(args);
  else if (mode === "mac-reinstall") await macReinstall(args);
  else if (mode === "update" && WIN) await update(args);
  else throw new Error(`Unknown mode ${mode}`);
  say("All checks passed");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  console.log(recentLog(0, 40));
  process.exit(1);
});
