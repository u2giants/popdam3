// Imports nothing: plain Node scripts read the files that use this.
export const TOOL_LOAD_FAILED = "Could not load this tool. Save your work, then reload.";

/** `import()` for a library used inside a page. The caller shows the message; it never reloads by itself. */
export async function loadTool<T>(importer: () => Promise<T>): Promise<T> {
  try {
    return await importer();
  } catch {
    throw new Error(TOOL_LOAD_FAILED);
  }
}
