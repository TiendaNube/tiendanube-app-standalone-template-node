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
