import type { FileTab } from "./types";

type Source = Pick<FileTab, "name" | "content">;
type Picker = (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;

export function savePicker() {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { showSaveFilePicker?: Picker }).showSaveFilePicker;
}

function filename(file: Source) {
  return file.name.split("/").pop() || "source.txt";
}

export function downloadSource(file: Source) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([file.content], { type: "application/octet-stream" }));
  link.download = filename(file);
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
}

export async function saveSource(file: Source) {
  const picker = savePicker();
  if (!picker) return downloadSource(file);
  const handle = await picker.call(window, { suggestedName: filename(file) });
  const stream = await handle.createWritable();
  try {
    await stream.write(file.content);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
  return handle.name;
}
