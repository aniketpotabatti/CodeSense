#!/usr/bin/env node
// A managed preview owns its own local control socket. Never signal a process
// just because it occupies the configured port or has a matching PID.
import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule, mergeAppEnv, projectRoot, readAppEnv } from "./with-app-env.mjs";

const root = projectRoot();
export function socketName(dir, platform = process.platform) {
  const id = createHash("sha256").update(dir).digest("hex").slice(0, 24);
  const name = "codesense-preview-" + id;
  return platform === "win32" ? "\\\\.\\pipe\\" + name : join(tmpdir(), name + ".sock");
}

export function parsePreviewArgs([action, ...rest]) {
  if (!action) return { error: "usage: node scripts/preview.mjs stop|restart" };
  if (rest.length) return { error: "unexpected argument: " + rest[0] };
  if (!["stop", "restart"].includes(action)) return { error: "unknown action: " + action };
  return { action };
}

export async function stop(path) {
  const client = connect(path);
  client.setTimeout(10000, () => client.destroy(new Error("Preview stop timed out")));
  try {
    await once(client, "connect");
    client.write("stop\n");
    const [message] = await once(client, "data");
    if (String(message).trim() !== "stopped") throw new Error("Unexpected preview reply");
    return true;
  } catch (error) {
    if (["ENOENT", "ECONNREFUSED"].includes(error.code)) return false;
    throw error;
  } finally {
    client.destroy();
  }
}

export function createController(closePreview) {
  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    socket.setTimeout(5000, () => socket.destroy());
    socket.once("data", async (data) => {
      if (data.toString() !== "stop\n") return socket.end("invalid");
      server.close();
      try {
        await closePreview();
        socket.end("stopped");
      } catch (error) {
        console.error(error);
        socket.end("failed");
      }
    });
  });
  return server;
}

async function serve() {
  const { preview } = await import("vite");
  const port = Number(process.env.CODESENSE_PREVIEW_PORT || 8081);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid preview port");
  const app = await preview({ preview: { port, host: "127.0.0.1", strictPort: true } });
  const controller = createController(async () => {
    await app.close();
    controller.once("close", () => process.exit(0));
  });
  controller.listen(socketName(root));
  await once(controller, "listening");
  process.send("ready");
  process.disconnect();
}

async function restart() {
  const cache = join(root, ".cache");
  mkdirSync(cache, { recursive: true });
  const log = openSync(join(cache, "preview.log"), "a");
  const child = fork(fileURLToPath(import.meta.url), ["serve"], {
    cwd: root, env: mergeAppEnv(readAppEnv(root), process.env),
    detached: true, windowsHide: true, stdio: ["ignore", log, log, "ipc"],
  });
  closeSync(log);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Preview startup timed out")), 60000);
      timer.unref();
      child.once("error", reject);
      child.once("exit", () => reject(new Error("Preview failed. Check .cache/preview.log")));
      child.once("message", () => { clearTimeout(timer); resolve(); });
    });
    child.unref();
    console.log("Production preview ready");
  } catch (error) {
    child.kill();
    throw error;
  }
}

if (isMainModule(import.meta.url)) {
  if (process.send && process.argv[2] === "serve") {
    await serve();
  } else {
    const args = parsePreviewArgs(process.argv.slice(2));
    if (args.error) throw new Error(args.error);
    await stop(socketName(root));
    if (args.action === "restart") await restart();
  }
}
