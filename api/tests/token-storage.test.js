const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const originalDirectory = process.cwd();
const directory = mkdtempSync(path.join(tmpdir(), "standalone-token-test-"));
process.env.TOKEN_ENCRYPTION_KEY = "b".repeat(64);
process.chdir(directory);
writeFileSync("db.json", JSON.stringify({
  credentials: [
    { access_token: "legacy-secret-1", token_type: "bearer", scope: "write_products", user_id: 1 },
    { access_token: "legacy-secret-2", token_type: "bearer", scope: "write_products", user_id: 2 },
  ],
}), { mode: 0o644 });

const { userRepository } = require("../src/repository");
const { encryptToken, decryptToken } = require("../src/utils/token-cipher");

after(() => {
  process.chdir(originalDirectory);
  rmSync(directory, { recursive: true, force: true });
});

test("legacy plaintext tokens are encrypted in place on startup", () => {
  userRepository.encryptLegacyCredentials();
  const raw = readFileSync("db.json", "utf8");
  assert.doesNotMatch(raw, /legacy-secret/);
  if (process.platform !== "win32") assert.equal(statSync("db.json").mode & 0o777, 0o600);
  assert.equal(userRepository.findOne(1).access_token, "legacy-secret-1");
  assert.equal(userRepository.findOne(2).access_token, "legacy-secret-2");

  userRepository.save({ access_token: "new-secret-1", token_type: "bearer", scope: "write_products", user_id: 1 });
  assert.doesNotMatch(readFileSync("db.json", "utf8"), /legacy-secret|new-secret/);
  assert.equal(userRepository.findOne(2).access_token, "legacy-secret-2");
});

test("tampered, truncated or misbound ciphertexts are rejected", () => {
  const value = encryptToken("secret", "tiendanube:1");
  const [prefix, version, iv, tag, data] = value.split(":");
  const truncated = [prefix, version, iv, Buffer.from(tag, "base64").subarray(0, 4).toString("base64"), data].join(":");
  const flipped = Buffer.from(data, "base64");
  flipped[0] ^= 1;
  assert.throws(() => decryptToken(truncated, "tiendanube:1"), /malformed/);
  assert.throws(() => decryptToken([prefix, version, iv, tag, flipped.toString("base64")].join(":"), "tiendanube:1"));
  assert.throws(() => decryptToken(value, "tiendanube:2"));
  process.env.TOKEN_ENCRYPTION_KEY = "c".repeat(64);
  assert.throws(() => decryptToken(value, "tiendanube:1"));
  process.env.TOKEN_ENCRYPTION_KEY = "b".repeat(64);
  assert.equal(decryptToken(value, "tiendanube:1"), "secret");
});
