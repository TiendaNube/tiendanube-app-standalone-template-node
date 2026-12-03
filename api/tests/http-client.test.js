const assert = require("node:assert/strict");
const test = require("node:test");
const { createHttpClient } = require("../src/config/http-client");

for (const [baseURL, path, expected] of [
  ["https://api.example.test/v1", "42/products", "/v1/42/products"],
  ["https://auth.example.test/apps/authorize/token", "/", "/apps/authorize/token/"],
]) {
  test(`resolves ${path} under ${baseURL}`, async () => {
    const client = createHttpClient({ baseURL });
    await client.post(path, {}, { adapter: async (config) => {
      assert.equal(client.getUri(config), new URL(expected, baseURL).href);
      assert.equal(config.maxRedirects, 0);
      return { data: {}, status: 200, statusText: "OK", headers: {}, config };
    } });
  });
}

test("rejects alternate destinations before dispatch", async () => {
  const client = createHttpClient({ baseURL: "https://api.example.test/v1" });
  const adapter = () => assert.fail("unexpected dispatch");
  for (const url of ["https://other.example.test", "//other.example.test", "\\\\other.example.test"]) {
    await assert.rejects(client.get(url, { adapter }), /relative Tiendanube request path/);
  }
  await assert.rejects(client.get("42/products", { adapter, baseURL: "https://other.example.test" }), /configured Tiendanube base URL/);
});
