import { rename, unlink, writeFile } from "node:fs/promises";

export type RenameFn = (from: string, to: string) => Promise<void>;
export class SwapRollbackError extends Error {}

export async function swapInCompressed(
  filePath: string,
  backupPath: string,
  tempPath: string,
  renameFn: RenameFn = rename,
): Promise<void> {
  try {
    // Reserve the backup name exclusively before moving any artwork.
    await writeFile(backupPath, "", { flag: "wx" });
    try {
      await renameFn(filePath, backupPath);
    } catch (error) {
      await unlink(backupPath);
      throw new Error(`Could not move original to ${backupPath}: ${(error as Error).message}`);
    }

    try {
      await renameFn(tempPath, filePath);
    } catch (swapError) {
      try {
        await renameFn(backupPath, filePath);
      } catch (restoreError) {
        throw new SwapRollbackError(
          `Swap failed (${(swapError as Error).message}) and restoring original failed (${(restoreError as Error).message}); original is at ${backupPath}`,
        );
      }
      throw new Error(`Swap failed, original restored: ${(swapError as Error).message}`);
    }
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}
