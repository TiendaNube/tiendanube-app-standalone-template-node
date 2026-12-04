const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const test = require("node:test");
const { verifyWebhook } = require("../src/middlewares/webhook.middleware.ts");

const body = Buffer.from('{ "store_id": 123, "event": "order/created" }\n');
const secret = "fictional-test-key";
const signature = createHmac("sha256", secret).update(body).digest("hex");

for (const [name, payload, header, key, accepted] of [
  ["accepts the signed bytes", body, signature, secret, true],
  ["rejects reserialized JSON", Buffer.from(JSON.stringify(JSON.parse(body))), signature, secret, false],
  ["rejects a missing signature", body, undefined, secret, false],
  ["rejects a truncated digest", body, signature.slice(2), secret, false],
  ["rejects malformed hex", body, "z".repeat(64), secret, false],
  ["rejects a different signing key", body, signature, "other-fictional-key", false],
  ["rejects a missing secret", body, signature, undefined, false],
  ["rejects an already parsed body", JSON.parse(body), signature, secret, false],
]) {
  test(name, (t) => {
    const previous = process.env.CLIENT_SECRET;
    t.after(() => {
      if (previous === undefined) delete process.env.CLIENT_SECRET;
      else process.env.CLIENT_SECRET = previous;
    });
    if (key === undefined) delete process.env.CLIENT_SECRET;
    else process.env.CLIENT_SECRET = key;

    const calls = [];
    verifyWebhook({
      body: payload,
      get(name) {
        assert.equal(name, "x-linkedstore-hmac-sha256");
        return header;
      },
    }, { sendStatus: (status) => calls.push(status) }, () => calls.push("next"));
    assert.deepEqual(calls, accepted ? ["next"] : [401]);
  });
}

test("verifies raw JSON through the webhook route before starting a session", async (t) => {
  for (const [name, value] of Object.entries({
    NODE_ENV: "test",
    SESSION_SECRET: "test-session-secret-at-least-32-bytes-long",
    FRONTEND_URL: "http://localhost:5173",
    CLIENT_SECRET: secret,
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }

  const request = require("supertest");
  const session = require("express-session");
  const { gzipSync } = require("node:zlib");
  const { mkdtempSync, rmSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const directory = mkdtempSync(join(tmpdir(), "standalone-webhook-test-"));
  const originalDirectory = process.cwd();
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let createApp;
  process.chdir(directory);
  try {
    ({ createApp } = require("../src/app.ts"));
  } finally {
    process.chdir(originalDirectory);
  }
  const client = request(createApp(new session.MemoryStore()));
  const post = () => client.post("/webhooks").type("application/json")
    .set("x-linkedstore-hmac-sha256", signature)
    .serialize((data) => data);

  const accepted = await post().send(body).expect(200);
  assert.equal(accepted.headers["set-cookie"], undefined);
  await post().send(JSON.stringify(JSON.parse(body))).expect(401);
  await post().send(Buffer.alloc(100 * 1024 + 1)).expect(413);
  await post().set("Content-Encoding", "gzip").send(gzipSync(body)).expect(415);
});
