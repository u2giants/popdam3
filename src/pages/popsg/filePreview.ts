export function openPreview<T extends { id: string }>(
  files: readonly T[], file: T, scope: "page" | "guide",
) {
  const index = files.findIndex((entry) => entry.id === file.id);
  return index < 0 ? null : { files, index, scope };
}

export function previewPosition<T>(preview: {
  files: readonly T[];
  index: number;
  scope: "page" | "guide";
}) {
  const { files, index, scope } = preview;
  return {
    file: files[index],
    previous: index > 0,
    next: index + 1 < files.length,
    label: `${index + 1} / ${files.length} ${scope === "page" ? "on this page" : "in this guide"}`,
  };
}

export function previewStep(event: Pick<KeyboardEvent,
  "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "defaultPrevented"
>, inside: boolean, previous: boolean, next: boolean) {
  if (!inside || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return 0;
  if (event.key === "ArrowLeft" && previous) return -1;
  if (event.key === "ArrowRight" && next) return 1;
  return 0;
}
