// GENERATED from supabase/functions/_shared/path-rules.json by scripts/sync-shared-copies.mjs. Do not edit.
// deno-fmt-ignore-file
export const PATH_RULES = {
  "folders": {
    "everyProgram": [
      "__macosx",
      "node_modules",
      ".git",
      ".svn"
    ],
    "agentsOnly": [
      "system volume information",
      "recycler",
      "$recycle.bin",
      "#recycle",
      "#snapshot",
      "#snapshots",
      "@eadir",
      "@sharebin",
      "@tmp",
      ".synologyworkingdirectory",
      ".spotlight-v100",
      ".trashes",
      ".fseventsd",
      ".appledouble",
      ".appledb",
      ".temporaryitems",
      "recovered",
      "adobe premiere pro auto-save",
      "_old",
      "sample"
    ],
    "serverOnly": [
      "__old",
      "___old",
      "temp",
      ".temp",
      ".hg",
      ".trash",
      ".recycle.bin"
    ]
  },
  "agentFolderPrefixes": [
    ".",
    "$",
    "@",
    "#"
  ],
  "junkFiles": {
    "everyProgram": [
      ".DS_Store",
      "Thumbs.db",
      "desktop.ini",
      "seafile-ignore.txt"
    ],
    "scannerAndCleanupOnly": [
      ".localized"
    ]
  },
  "junkFilePrefixes": [
    "._",
    "~"
  ],
  "junkPathText": "__MACOSX"
} as const;
