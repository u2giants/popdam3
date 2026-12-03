import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type SmbFs, isShortName, resolveExistingSmbPath, longPath, matchMangledFile, matchSmbName, normalizeSmbName, splitSmbRoot } from "./smb-resolve";

describe("normalizeSmbName", () => {
  it("maps catia private-use quotes to ASCII", () => {
    assert.equal(normalizeSmbName("10\uF022Wall.psd"), '10"Wall.psd');
  });
});

describe("matchSmbName", () => {
  it("matches a catia-listed name to the database name with a quote", () => {
    assert.equal(matchSmbName('10"Wall.psd', ["other.psd", "10\uF022Wall.psd"]), "10\uF022Wall.psd");
  });

  it("does not match a different file whose name only lacks the quote", () => {
    assert.equal(matchSmbName('10"Wall.psd', ["10Wall.psd"]), null);
  });

  it("returns null when nothing matches", () => {
    assert.equal(matchSmbName('10"Wall.psd', ["9Wall.psd"]), null);
  });

  it("returns null when two listed names are ambiguous", () => {
    assert.equal(matchSmbName('10"Wall.psd', ["10\uF022Wall.psd", '10"Wall.psd']), null);
  });
});

describe("splitSmbRoot", () => {
  it("handles a drive-letter mount", () => {
    assert.deepEqual(splitSmbRoot("Z:\\Decor\\a.psd"), { root: "Z:\\", segments: ["Decor", "a.psd"] });
  });

  it("handles a UNC share path", () => {
    assert.deepEqual(splitSmbRoot("\\\\192.0.2.101\\mac\\Decor\\a.psd"), {
      root: "\\\\192.0.2.101\\mac\\",
      segments: ["Decor", "a.psd"],
    });
  });

  it("returns null for a relative path", () => {
    assert.equal(splitSmbRoot("Decor\\a.psd"), null);
  });
});

describe("matchMangledFile", () => {
  const exp = { size: 1000, mtimeMs: 1_700_000_000_000 };
  const stats: Record<string, { size: number; mtimeMs: number }> = {
    "4TQCYS~A.AI": { size: 1000, mtimeMs: 1_700_000_000_000 },
    "59PKMD~9.AI": { size: 999, mtimeMs: 1_700_000_000_000 },
    "5LYMWU~4.PSD": { size: 1000, mtimeMs: 1_700_000_000_000 },
  };
  const statOf = (n: string) => stats[n];

  it("picks the single mangled same-extension entry with matching size and mtime", () => {
    assert.equal(
      matchMangledFile('4_POWERPUFF "x".ai', ["4TQCYS~A.AI", "59PKMD~9.AI"], statOf, exp),
      "4TQCYS~A.AI",
    );
  });

  it("refuses when no entry matches", () => {
    assert.equal(matchMangledFile("a.ai", ["59PKMD~9.AI"], statOf, exp), null);
  });

  it("refuses a match with a different extension", () => {
    assert.equal(matchMangledFile("a.ai", ["5LYMWU~4.PSD"], statOf, exp), null);
  });

  it("refuses when two entries match", () => {
    const two = { "AAA~1.AI": exp, "BBB~2.AI": exp };
    assert.equal(matchMangledFile("a.ai", ["AAA~1.AI", "BBB~2.AI"], (n) => two[n as keyof typeof two], exp), null);
  });

  it("ignores long names that are not mangled", () => {
    assert.equal(matchMangledFile("a.ai", ["normal.ai"], () => exp, exp), null);
  });

  it("one unreadable candidate does not hide the right one", () => {
    const flakyStat = (n: string) => {
      if (n === "BAD001~1.AI") throw new Error("EACCES: permission denied");
      if (n === "4TQCYS~A.AI") return exp;
      throw new Error("ENOENT");
    };
    assert.equal(matchMangledFile('4_POWERPUFF "x".ai', ["BAD001~1.AI", "4TQCYS~A.AI"], flakyStat, exp), "4TQCYS~A.AI");
  });
});

describe("isShortName", () => {
  it("real short names are candidates", () => {
    for (const yes of ["4TQCYS~A.AI", "1736GU~Y"]) {
      assert.equal(isShortName(yes), true, `expected ${yes} to be a short name`);
    }
    for (const no of ["~tmp", "my~notes", "abc~1.ai", "ABCDEFGHI~1", "ABCDEF~12"]) {
      assert.equal(isShortName(no), false, `expected ${no} not to be a short name`);
    }
  });
});

describe("longPath", () => {
  it("adds the extended-length prefix to a drive path on Windows", () => {
    assert.equal(longPath("Z:\\Decor\\a.ai", "win32"), "\\\\?\\Z:\\Decor\\a.ai");
  });

  it("uses the UNC extended form for a share path on Windows", () => {
    assert.equal(longPath("\\\\host\\mac\\a.ai", "win32"), "\\\\?\\UNC\\host\\mac\\a.ai");
  });

  it("leaves paths alone off Windows and when already prefixed", () => {
    assert.equal(longPath("Z:\\a.ai", "linux"), "Z:\\a.ai");
    assert.equal(longPath("\\\\?\\Z:\\a.ai", "win32"), "\\\\?\\Z:\\a.ai");
  });
});

describe("resolveExistingSmbPath with mangled folders", () => {
  // Models edgesynology1: folders `10"`, `12"`, `14"` listed only as 8.3 names.
  const exp = { size: 2916917, mtimeMs: 1_699_000_000_000 };
  const tree: Record<string, { dir: boolean; size?: number; mtimeMs?: number }> = {
    "Z:\\E": { dir: true },
    "Z:\\E\\1736GU~Y": { dir: true },
    "Z:\\E\\17N5OA~K": { dir: true },
    "Z:\\E\\18R430~O": { dir: true },
    "Z:\\E\\17N5OA~K\\PQK": { dir: true },
    "Z:\\E\\17N5OA~K\\PQK\\PQK mockup.jpg": { dir: false, ...exp },
    "Z:\\E\\18R430~O\\OTHER": { dir: true },
  };
  const fs: SmbFs = {
    exists: (p) => p in tree,
    list: (p) => {
      if (!(p in tree)) throw new Error("ENOENT");
      return Object.keys(tree)
        .filter((k) => k.startsWith(p + "\\") && !k.slice(p.length + 1).includes("\\"))
        .map((k) => k.slice(p.length + 1));
    },
    stat: (p) => {
      const n = tree[p];
      if (!n) throw new Error("ENOENT");
      return { size: n.size ?? 0, mtimeMs: n.mtimeMs ?? 0, isDirectory: n.dir };
    },
  };
  const wanted = "Z:\\E\\12\uF022\\PQK\\PQK mockup.jpg";

  it("finds the file through the one mangled folder that contains the rest of the path", () => {
    assert.equal(resolveExistingSmbPath(wanted, exp, fs), "Z:\\E\\17N5OA~K\\PQK\\PQK mockup.jpg");
  });

  it("refuses when two mangled folders both contain the rest of the path", () => {
    const dup = { ...tree, "Z:\\E\\1736GU~Y\\PQK": { dir: true }, "Z:\\E\\1736GU~Y\\PQK\\PQK mockup.jpg": { dir: false, ...exp } };
    const fs2: SmbFs = { ...fs, exists: (p) => p in dup, list: (p) => Object.keys(dup).filter((k) => k.startsWith(p + "\\") && !k.slice(p.length + 1).includes("\\")).map((k) => k.slice(p.length + 1)), stat: (p) => ({ size: dup[p]?.size ?? 0, mtimeMs: dup[p]?.mtimeMs ?? 0, isDirectory: !!dup[p]?.dir }) };
    assert.equal(resolveExistingSmbPath(wanted, exp, fs2), wanted);
  });

  it("returns the input unchanged when no mangled folder holds the file", () => {
    const missing = "Z:\\E\\12\uF022\\NOPE\\x.jpg";
    assert.equal(resolveExistingSmbPath(missing, exp, fs), missing);
  });

  it("ordinary ~ folder is never a candidate", () => {
    const t: Record<string, { dir: boolean; size?: number; mtimeMs?: number }> = {
      "Z:\\E": { dir: true },
      "Z:\\E\\~tmp": { dir: true },
      "Z:\\E\\~tmp\\PQK": { dir: true },
      "Z:\\E\\~tmp\\PQK\\PQK mockup.jpg": { dir: false, ...exp },
      "Z:\\E\\my~notes": { dir: true },
      "Z:\\E\\my~notes\\PQK": { dir: true },
      "Z:\\E\\my~notes\\PQK\\PQK mockup.jpg": { dir: false, ...exp },
    };
    const fsOrdinary: SmbFs = {
      exists: (p) => p in t,
      list: (p) => {
        if (!(p in t)) throw new Error("ENOENT");
        return Object.keys(t)
          .filter((k) => k.startsWith(p + "\\") && !k.slice(p.length + 1).includes("\\"))
          .map((k) => k.slice(p.length + 1));
      },
      stat: (p) => {
        const n = t[p];
        if (!n) throw new Error("ENOENT");
        return { size: n.size ?? 0, mtimeMs: n.mtimeMs ?? 0, isDirectory: n.dir };
      },
    };
    assert.equal(resolveExistingSmbPath(wanted, exp, fsOrdinary), wanted);
  });

  it("one unreadable candidate does not hide the right one during path resolution", () => {
    const t: Record<string, { dir: boolean; size?: number; mtimeMs?: number }> = {
      "Z:\\E": { dir: true },
      "Z:\\E\\BAD001~1": { dir: true },
      "Z:\\E\\17N5OA~K": { dir: true },
      "Z:\\E\\17N5OA~K\\PQK": { dir: true },
      "Z:\\E\\17N5OA~K\\PQK\\PQK mockup.jpg": { dir: false, ...exp },
    };
    const fsUnreadable: SmbFs = {
      exists: (p) => p in t && p !== "Z:\\E\\BAD001~1",
      list: (p) => {
        if (!(p in t)) throw new Error("ENOENT");
        return Object.keys(t)
          .filter((k) => k.startsWith(p + "\\") && !k.slice(p.length + 1).includes("\\"))
          .map((k) => k.slice(p.length + 1));
      },
      stat: (p) => {
        if (p === "Z:\\E\\BAD001~1") throw new Error("EACCES: permission denied");
        const n = t[p];
        if (!n) throw new Error("ENOENT");
        return { size: n.size ?? 0, mtimeMs: n.mtimeMs ?? 0, isDirectory: n.dir };
      },
    };
    assert.equal(resolveExistingSmbPath(wanted, exp, fsUnreadable), "Z:\\E\\17N5OA~K\\PQK\\PQK mockup.jpg");
  });

  it("depth limit stops deep probing", () => {
    const makeNested = (levels: number): { fsNested: SmbFs; target: string; resolved: string } => {
      const dirs: string[] = [];
      const t: Record<string, { dir: boolean; size?: number; mtimeMs?: number }> = { "Z:\\": { dir: true } };
      let cur = "Z:\\";
      for (let idx = 1; idx <= levels; idx += 1) {
        const seg = `D${idx}AAA~1`;
        dirs.push(seg);
        cur = cur.endsWith("\\") ? cur + seg : cur + "\\" + seg;
        t[cur] = { dir: true };
      }
      const resolved = cur + "\\art.ai";
      t[resolved] = { dir: false, ...exp };
      const fsNested: SmbFs = {
        exists: (p) => p in t,
        list: (p) => {
          const prefix = p.endsWith("\\") ? p : p + "\\";
          if (!(p in t)) throw new Error("ENOENT");
          return Object.keys(t)
            .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes("\\"))
            .map((k) => k.slice(prefix.length));
        },
        stat: (p) => {
          const n = t[p];
          if (!n) throw new Error("ENOENT");
          return { size: n.size ?? 0, mtimeMs: n.mtimeMs ?? 0, isDirectory: n.dir };
        },
      };
      const target = "Z:\\" + dirs.map((_, idx) => `12\uF022_${idx}`).join("\\") + "\\art.ai";
      return { fsNested, target, resolved };
    };

    const three = makeNested(3);
    assert.equal(resolveExistingSmbPath(three.target, exp, three.fsNested), three.resolved);

    const five = makeNested(5);
    assert.equal(resolveExistingSmbPath(five.target, exp, five.fsNested), five.target);
  });

  it("call budget stops wide trees", () => {
    let smbCalls = 0;
    const t: Record<string, { dir: boolean; size?: number; mtimeMs?: number }> = { "Z:\\W": { dir: true } };
    for (let i = 0; i < 20; i += 1) {
      const d1 = `Z:\\W\\D${String(i).padStart(2, "0")}AA~1`;
      t[d1] = { dir: true };
      for (let j = 0; j < 35; j += 1) {
        const d2 = `${d1}\\S${String(j).padStart(2, "0")}AA~1`;
        t[d2] = { dir: true };
      }
    }
    const targetFile = "Z:\\W\\D00AA~1\\S00AA~1\\art.ai";
    t[targetFile] = { dir: false, ...exp };

    const fsWide: SmbFs = {
      exists: (p) => p in t,
      list: (p) => {
        smbCalls += 1;
        const prefix = p + "\\";
        return Object.keys(t)
          .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes("\\"))
          .map((k) => k.slice(prefix.length));
      },
      stat: (p) => {
        smbCalls += 1;
        const n = t[p];
        if (!n) throw new Error("ENOENT");
        return { size: n.size ?? 0, mtimeMs: n.mtimeMs ?? 0, isDirectory: n.dir };
      },
    };

    const wideWanted = "Z:\\W\\12\uF022\\14\uF022\\art.ai";
    assert.equal(resolveExistingSmbPath(wideWanted, exp, fsWide), wideWanted);
    assert.ok(smbCalls <= 500, `expected <= 500 SMB calls, got ${smbCalls}`);
    assert.ok(smbCalls >= 400, `expected budget to run near 500 calls before stopping, got ${smbCalls}`);
  });

  it("returns the input when the final sibling runs out of calls after an earlier hit", () => {
    const firstHit = "Z:\\E\\FIRST~1\\art.ai";
    const finalFolder = "Z:\\E\\FINAL~1";
    const competingFile = "MATCH~1.AI";
    // The parent listing, two directory stats, and final listing leave 496 file stats.
    const candidates = Array.from({ length: 496 }, (_, i) => `F${i}~1.AI`);
    const fsFinalSibling: SmbFs = {
      exists: (p) => p === "Z:\\E" || p === firstHit,
      list: (p) => p === finalFolder ? candidates : ["FIRST~1", "FINAL~1"],
      stat: (p) => p.startsWith(finalFolder + "\\")
        ? { size: p.endsWith(competingFile) ? exp.size : 0, mtimeMs: exp.mtimeMs, isDirectory: false }
        : { size: 0, mtimeMs: 0, isDirectory: true },
    };
    const target = "Z:\\E\\12\uF022\\art.ai";

    assert.equal(resolveExistingSmbPath(target, exp, fsFinalSibling), firstHit);
    candidates.push(competingFile);
    assert.equal(resolveExistingSmbPath(target, exp, fsFinalSibling), target);
  });

  it("a throwing branch is skipped", () => {
    const fsThrowingBranch: SmbFs = {
      ...fs,
      exists: (p) => {
        if (p.startsWith("Z:\\E\\1736GU~Y\\")) throw new Error("EIO: SMB session dropped");
        return fs.exists(p);
      },
      list: (p) => {
        if (p === "Z:\\E\\1736GU~Y") throw new Error("EIO: SMB session dropped");
        return fs.list(p);
      },
    };
    assert.equal(resolveExistingSmbPath(wanted, exp, fsThrowingBranch), "Z:\\E\\17N5OA~K\\PQK\\PQK mockup.jpg");
  });

  it("resolveExistingSmbPath never throws", () => {
    const fsBroken: SmbFs = {
      exists: () => {
        throw new Error("EIO: share offline");
      },
      list: () => {
        throw new Error("EIO: share offline");
      },
      stat: () => {
        throw new Error("EIO: share offline");
      },
    };
    assert.equal(resolveExistingSmbPath(wanted, exp, fsBroken), wanted);
  });
});
