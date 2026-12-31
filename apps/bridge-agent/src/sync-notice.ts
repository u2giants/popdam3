/**
 * Synology Drive does not notice a change made from inside this container, so the second file
 * server would keep the large TIFF (#2543). Opening the file for writing over the network and
 * closing it again, without writing anything, makes Drive send the present version with its date.
 */
import { spawn } from "node:child_process";

const LIMIT_MS = 60_000;

export interface NetworkLogin {
  /** //server/share, the same folder as the mount root */
  share: string;
  user: string;
  password: string;
}

export function openOverNetwork(login: NetworkLogin, relativePath: string, program = "smbclient"): Promise<void> {
  // The program reads one command per line, with the name in quotes: these would end either early.
  // eslint-disable-next-line no-control-regex
  if (/["\\\u0000-\u001f]/.test(relativePath)) return Promise.reject(new Error("The file name cannot be used over the network"));
  return new Promise((resolve, reject) => {
    const child = spawn(program, [login.share, "-U", login.user, "-m", "SMB3"], {
      // The password goes only here: arguments are visible to every process.
      env: { PATH: process.env.PATH, PASSWD: login.password },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: LIMIT_MS,
      killSignal: "SIGKILL",
    });
    let out = "";
    child.stdout.on("data", (part) => (out += part));
    child.stderr.on("data", (part) => (out += part));
    child.on("error", reject);
    child.stdin.on("error", () => {}); // It stopped before reading; "close" has the reason.
    child.on("close", () => {
      // It says "read/write" for a file this login may only read, too; the artwork share lets it write.
      if (/open file .* for read\/write fnum \d+/.test(out)) resolve();
      else reject(new Error(out.match(/NT_STATUS_\w+/)?.[0] ?? "No answer from the file server"));
    });
    child.stdin.end(`open "${relativePath.replaceAll("/", "\\")}"\n`);
  });
}
