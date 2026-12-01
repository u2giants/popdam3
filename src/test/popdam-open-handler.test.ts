import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const handlerPath = path.resolve(__dirname, "../../public/downloads/popdam-open.js");
const handlerSource = fs.readFileSync(handlerPath, "utf8");

class WScriptQuitError extends Error {
  constructor(public readonly code: number) {
    super(`WScript.Quit(${code})`);
  }
}

function getWindowsParentFolder(target: string): string {
  if (!target) return "";
  if (/^[A-Za-z]:\\?$/.test(target)) return "";
  const cleaned = target.replace(/\\+$/, "");
  if (/^\\\\[^\\]+\\[^\\]+$/.test(cleaned)) return "";
  const lastSep = cleaned.lastIndexOf("\\");
  if (lastSep < 0) return "";
  if (lastSep === 2 && /^[A-Za-z]:/.test(cleaned)) {
    return cleaned.slice(0, 3);
  }
  return cleaned.slice(0, lastSep);
}

function runHandler(args: string[], existingFolders: string[] = []) {
  const folderSet = new Set(existingFolders);
  const opened: string[] = [];
  const echoes: string[] = [];
  let quitCode: number | null = null;

  const sandbox = {
    WScript: {
      Arguments: {
        length: args.length,
        Item(index: number) {
          return args[index];
        },
      },
      Quit(code = 0) {
        throw new WScriptQuitError(code);
      },
      Echo(message: string) {
        echoes.push(String(message));
      },
    },
    ActiveXObject: function ActiveXObject(progId: string) {
      if (progId === "Scripting.FileSystemObject") {
        return {
          FolderExists(target: string) {
            return folderSet.has(target);
          },
          GetParentFolderName(target: string) {
            return getWindowsParentFolder(target);
          },
        };
      }
      if (progId === "Shell.Application") {
        return {
          Open(target: string) {
            opened.push(target);
          },
        };
      }
      throw new Error(`Unexpected ActiveXObject: ${progId}`);
    },
  };

  try {
    vm.runInNewContext(handlerSource, sandbox, { filename: "popdam-open.js" });
  } catch (error) {
    if (error instanceof WScriptQuitError) {
      quitCode = error.code;
    } else {
      throw error;
    }
  }

  return { opened, echoes, quitCode };
}

describe("public/downloads/popdam-open.js", () => {
  it("opens a UNC folder", () => {
    const folder = "\\\\NAS\\share\\Projects\\Art";
    const result = runHandler([`popdam://open-folder?path=${encodeURIComponent(folder)}`], [folder]);

    expect(result.quitCode).toBeNull();
    expect(result.echoes).toEqual([]);
    expect(result.opened).toEqual([folder]);
  });

  it("opens the parent of a UNC file", () => {
    const parent = "\\\\NAS\\share\\Projects\\Art";
    const file = `${parent}\\artwork.exe`;
    const result = runHandler([`popdam://open-folder?path=${encodeURIComponent(file)}`], [parent]);

    expect(result.quitCode).toBeNull();
    expect(result.echoes).toEqual([]);
    expect(result.opened).toEqual([parent]);
  });

  it("opens a drive path", () => {
    const folder = "C:\\PopDAM\\Assets";
    const result = runHandler([`popdam://open-folder?path=${encodeURIComponent(folder)}`], [folder]);

    expect(result.quitCode).toBeNull();
    expect(result.echoes).toEqual([]);
    expect(result.opened).toEqual([folder]);
  });

  it("accepts the slash ShellExecute inserts after the host", () => {
    const folder = "\\\\NAS\\share\\Art";
    const result = runHandler([`popdam://open-folder/?path=${encodeURIComponent(folder)}`], [folder]);

    expect(result.quitCode).toBeNull();
    expect(result.echoes).toEqual([]);
    expect(result.opened).toEqual([folder]);
  });

  it("decodes %25 literally once", () => {
    const decodedOnce = "C:\\Art\\100%25";
    const doubleDecoded = "C:\\Art\\100%";
    const result = runHandler(
      [`popdam://open-folder?path=${encodeURIComponent(decodedOnce)}`],
      [decodedOnce, doubleDecoded],
    );

    expect(result.quitCode).toBeNull();
    expect(result.echoes).toEqual([]);
    expect(result.opened).toEqual([decodedOnce]);
  });

  it("refuses \\\\.\\ device paths", () => {
    for (const devicePath of ["\\\\.\\PhysicalDrive0", "\\\\.\\c:"]) {
      const result = runHandler(
        [`popdam://open-folder?path=${encodeURIComponent(devicePath)}`],
        [devicePath],
      );
      expect(result.quitCode).toBe(1);
      expect(result.opened).toEqual([]);
    }
  });

  it("refuses quotes, pipes and colons after the drive", () => {
    for (const hostilePath of ['C:\\a"&calc&"', "C:\\a|b", "C:\\a:stream"]) {
      const result = runHandler(
        [`popdam://open-folder?path=${encodeURIComponent(hostilePath)}`],
        [hostilePath],
      );
      expect(result.quitCode).toBe(1);
      expect(result.opened).toEqual([]);
    }
  });

  it("refuses a non-popdam prefix", () => {
    for (const uri of [
      `popdam://evil?path=${encodeURIComponent("C:\\PopDAM\\Assets")}`,
      `popdamx://open-folder?path=${encodeURIComponent("C:\\PopDAM\\Assets")}`,
    ]) {
      const result = runHandler([uri], ["C:\\PopDAM\\Assets"]);
      expect(result.quitCode).toBe(1);
      expect(result.opened).toEqual([]);
    }
  });

  it("refuses two arguments", () => {
    const folder = "C:\\PopDAM\\Assets";
    const result = runHandler(
      [`popdam://open-folder?path=${encodeURIComponent(folder)}`, "extra-arg"],
      [folder],
    );

    expect(result.quitCode).toBe(1);
    expect(result.opened).toEqual([]);
  });

  it("refuses malformed percent encoding", () => {
    const result = runHandler(["popdam://open-folder?path=C%3A%5C%E0%A4%A"], ["C:\\"]);

    expect(result.quitCode).toBe(1);
    expect(result.opened).toEqual([]);
  });

  it("reports folder not found", () => {
    const result = runHandler(
      [`popdam://open-folder?path=${encodeURIComponent("\\\\NAS\\share\\Missing\\Folder")}`],
      [],
    );

    expect(result.quitCode).toBe(1);
    expect(result.echoes).toEqual([
      "Folder not found. Check that your NAS or Synology Drive is available.",
    ]);
    expect(result.opened).toEqual([]);
  });
});
