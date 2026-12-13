import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { connect, createServer } from "node:net";
import { test } from "node:test";
import { createController, parsePreviewArgs, socketName, stop } from "./preview.mjs";

for (const action of ["stop", "restart"]) {
  test("accepts " + action, () => assert.deepEqual(parsePreviewArgs([action]), { action }));
}
for (const args of [[], ["reload"], ["restart", "--force"], ["serve"]]) {
  test("rejects " + JSON.stringify(args), () => assert.ok(parsePreviewArgs(args).error));
}
test("control paths are project specific and portable", () => {
  assert.notEqual(socketName("a"), socketName("b"));
  assert.equal(socketName("a"), socketName("a"));
  assert.ok(socketName("a", "win32").startsWith("\\\\.\\pipe\\"));
  assert.ok(socketName("b", "linux").endsWith(".sock"));
});
test("a missing managed preview does not affect an unrelated listener", async (t) => {
  const other = createServer().listen(0, "127.0.0.1");
  t.after(() => other.close());
  await once(other, "listening");
  assert.equal(await stop(socketName(randomUUID())), false);
  assert.ok(other.listening);
});
test("shutdown acknowledges completion and rejects unknown messages", async (t) => {
  const path = socketName(randomUUID());
  let closed = 0;
  const server = createController(async () => { closed++; }).listen(path);
  t.after(() => { if (server.listening) server.close(); });
  await once(server, "listening");
  const client = connect(path);
  client.write("other");
  const [message] = await once(client, "data");
  client.destroy();
  assert.equal(String(message), "invalid");
  assert.equal(closed, 0);
  assert.equal(await stop(path), true);
  assert.equal(closed, 1);
  assert.equal(await stop(path), false);
});
