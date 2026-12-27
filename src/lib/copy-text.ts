import { toast } from "sonner";

export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
    return true;
  } catch {
    toast.error("Could not copy. Select the text and copy it yourself.");
    return false;
  }
}
