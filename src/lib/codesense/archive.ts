import { BlobReader, BlobWriter, TextReader, ZipReader, ZipWriter } from "@zip.js/zip.js";
import { readFiles, validatePath } from "./workspace.ts";
import type { FileTab } from "./types";

const limit = 5_000_000;
const options = { useWebWorkers: false };

export async function importZip(file: File) {
  if (file.size > limit) throw Error("Archive too large");
  const reader = new ZipReader(new BlobReader(file), options);
  const entries: { name: string; file: File }[] = [];
  let remaining = limit;
  let count = 0;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      const name = entry.directory ? entry.filename.replace(/\/$/, "") : entry.filename;
      if (++count > 300 || validatePath(name, []) || entry.encrypted)
        throw Error("Unsafe archive entry");
      if (entry.directory) continue;
      if (entries.length >= 150 || entry.uncompressedSize > Math.min(remaining, 1_000_000))
        throw Error("Archive exceeds workspace limits");
      const data = new Uint8Array(entry.uncompressedSize);
      let offset = 0;
      await entry.getData(
        new WritableStream<Uint8Array>({
          write(chunk) {
            if (chunk.length > data.length - offset) throw Error("Invalid entry size");
            data.set(chunk, offset);
            offset += chunk.length;
          },
        }),
        { checkSignature: true },
      );
      if (offset !== data.length) throw Error("Incomplete entry");
      remaining -= offset;
      entries.push({ name, file: new File([data], name) });
    }
    const result = await readFiles(entries, []);
    if (!result.added.length) throw Error("No source files");
    return result;
  } finally {
    await reader.close();
  }
}

export async function exportZip(files: FileTab[]) {
  const writer = new ZipWriter(new BlobWriter("application/zip"), options);
  const included = files.filter((file) => !file.deleted);
  for (const file of included) {
    if (validatePath(file.name, included, file.id)) throw Error("Invalid file path");
    await writer.add(file.name, new TextReader(file.content));
  }
  return writer.close();
}
