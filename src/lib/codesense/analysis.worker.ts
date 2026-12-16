import { computeComplexity } from "./complexity";
import { auditSecurity } from "./security-audit";
import type { FileTab } from "./types";

self.onmessage = ({ data }: MessageEvent<{ file: FileTab; mode: "profile" | "audit" }>) => {
  const { content, language } = data.file;
  const result = data.mode === "profile"
    ? computeComplexity(content, language)
    : auditSecurity(content, language);
  self.postMessage(result);
};
