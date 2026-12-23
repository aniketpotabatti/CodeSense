import { indexWorkspace, metrics, type Source } from "./intelligence";
export type Job = { files: Source[]; active: string } | { before: Source; after: Source };
self.onmessage = ({ data }: MessageEvent<Job>) => {
  self.postMessage(
    "files" in data
      ? indexWorkspace(data.files, data.active)
      : [metrics(data.before), metrics(data.after)],
  );
};
