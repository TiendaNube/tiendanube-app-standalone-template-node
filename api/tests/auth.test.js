const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { createServer } = require("node:http");
const { mkdtempSync, readFileSync, rmSync, statSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const request = require("supertest");
const session = require("express-session");

const frontend = "http://localhost:5173";
const originalDirectory = process.cwd();
const directory = mkdtempSync(path.join(tmpdir(), "standalone-auth-test-"));
let app;
let store;
let redis;
let upstream;
let upstreamUrl;
let tokenRequests = 0;
const productRequests = [];

const callStore = (method, ...args) => new Promise((resolve, reject) => {
  store[method](...args, (error, result) => error ? reject(error) : resolve(result));
});

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-bytes-long";
  process.env.TOKEN_ENCRYPTION_KEY = "a".repeat(64);
  process.env.FRONTEND_URL = frontend;
  process.env.CLIENT_ID = "123";
  process.env.CLIENT_SECRET = "test-client-secret";
  process.env.CLIENT_EMAIL = "test@example.test";
  delete process.env.TRUST_PROXY;
  process.chdir(directory);

  upstream = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url.startsWith("/token")) {
      tokenRequests++;
      let body = "";
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body);
      assert.equal(payload.client_id, "123");
      assert.equal(payload.client_secret, "test-client-secret");
      if (payload.code === "rejected") {
        res.statusCode = 400;
        res.end(JSON.stringify({ message: "oauth-secret-error", description: "test-client-secret" }));
        return;
      }
      if (payload.code === "malformed") {
        res.end(JSON.stringify({ access_token: "oauth-secret-malformed", user_id: "invalid" }));
        return;
      }
      res.end(JSON.stringify({
        access_token: `oauth-secret-${payload.code}`,
        token_type: "bearer",
        scope: "write_products",
        user_id: payload.code,
      }));
      return;
    }
    productRequests.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    res.end(JSON.stringify(req.method === "GET" ? [{ id: 1 }] : { id: 1 }));
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
  process.env.TIENDANUBE_AUTENTICATION_URL = `${upstreamUrl}/token`;
  process.env.TIENDANUBE_API_URL = upstreamUrl;

  store = new session.MemoryStore();
  if (process.env.TEST_REDIS_URL) {
    const { createClient } = require("redis");
    const { RedisStore } = await import("connect-redis");
    redis = createClient({ url: process.env.TEST_REDIS_URL });
    await redis.connect();
    store = new RedisStore({ client: redis, prefix: `ecs-2520-test:${process.pid}:` });
  }
  const { createApp } = require("../src/app");
  const { tiendanubeAuthClient, tiendanubeApiClient } = require("../src/config");
  tiendanubeAuthClient.defaults.proxy = false;
  tiendanubeApiClient.defaults.proxy = false;
  app = createApp(store);
});

after(async () => {
  if (store) await callStore("clear");
  if (redis) await redis.quit();
  if (upstream) await new Promise((resolve) => upstream.close(resolve));
  process.chdir(originalDirectory);
  rmSync(directory, { recursive: true, force: true });
});

const cookieOf = (response) => response.headers["set-cookie"][0].split(";")[0];
const sessionIdOf = (cookie) => {
  const signed = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));
  return signed.slice(2, signed.lastIndexOf("."));
};

const beginLogin = async (agent) => {
  const response = await agent.post("/auth/login").set("Origin", frontend).expect(200);
  const url = new URL(response.body.authorization_url);
  assert.equal(url.origin, upstreamUrl);
  assert.equal(url.pathname, "/apps/123/authorize");
  return { response, state: url.searchParams.get("state") };
};

const login = async (userId = "101") => {
  const agent = request.agent(app);
  const start = await beginLogin(agent);
  const response = await agent.get("/auth/install").query({ code: userId, state: start.state }).expect(303);
  assert.equal(response.headers.location, `${frontend}/`);
  const current = await agent.get("/auth/session").expect(200);
  return { agent, start, response, current };
};

test("login only starts OAuth, even when a store already has credentials", async () => {
  await login();
  const agent = request.agent(app);
  const { response } = await beginLogin(agent);
  assert.deepEqual(Object.keys(response.body), ["authorization_url"]);
  await agent.get("/auth/session").expect(401);
});

test("installation returns no OAuth credentials and rotates the session", async () => {
  const { agent, start, response, current } = await login("101");
  assert.equal(current.body.authenticated, true);
  assert.equal(current.body.user_id, 101);
  assert.match(current.body.csrf_token, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(current.body).sort(), ["authenticated", "csrf_token", "user_id"]);
  assert.match(response.headers["set-cookie"][0], /HttpOnly/);
  assert.match(response.headers["set-cookie"][0], /SameSite=Lax/);
  assert.equal(current.headers["cache-control"], "no-store");
  const cookie = cookieOf(response);
  assert.notEqual(cookie, cookieOf(start.response));
  await request(app).get("/auth/session").set("Cookie", cookieOf(start.response)).expect(401);
  const saved = await callStore("get", sessionIdOf(cookie));
  assert.doesNotMatch(JSON.stringify([response.body, response.headers, current.body, saved]), /oauth-secret|access_token|token_type|write_products|test-client-secret/);
  await agent.get("/auth/session").expect(200);
  await request(app).get("/auth/session").set("Cookie", cookie).expect(200);
});

test("OAuth tokens are encrypted at rest and plaintext records are rejected", async () => {
  await login("202");
  const file = path.join(directory, "db.json");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  const raw = readFileSync(file, "utf8");
  assert.doesNotMatch(raw, /oauth-secret/);
  const { userRepository } = require("../src/repository");
  assert.equal(userRepository.findOne(202).access_token, "oauth-secret-202");
  const saved = JSON.parse(raw).credentials.find((credential) => credential.user_id === 202);
  assert.match(saved.access_token, /^enc:v1:/);
  const { decryptToken } = require("../src/utils/token-cipher");
  assert.throws(() => decryptToken("plaintext-token", "tiendanube:202"), /not encrypted/);
  assert.throws(() => decryptToken(saved.access_token, "tiendanube:203"));
});

test("store-initiated installation discards an unbound code and starts a fresh OAuth flow", async () => {
  const count = tokenRequests;
  const agent = request.agent(app);
  const response = await agent.get("/auth/install?code=attacker-code").expect(303);
  const url = new URL(response.headers.location);
  assert.equal(url.origin, upstreamUrl);
  assert.match(url.searchParams.get("state"), /^[a-f0-9]{64}$/);
  assert.equal(tokenRequests, count);
  await agent.get("/auth/session").expect(401);
  await agent.get("/auth/install").query({ code: "101", state: url.searchParams.get("state") }).expect(303);
  await agent.get("/auth/session").expect(200);
});

test("OAuth rejects missing cookies, invalid state, malformed codes and replay", async () => {
  const agent = request.agent(app);
  const { state } = await beginLogin(agent);
  const count = tokenRequests;
  await request(app).get("/auth/install").query({ code: "101", state }).expect(400);
  await agent.get("/auth/install").query({ code: "101", state: "a".repeat(64) }).expect(400);
  await agent.get("/auth/install").query({ code: ["101", "202"], state }).expect(400);
  await agent.get("/auth/install").query({ code: "x".repeat(2049), state }).expect(400);
  assert.equal(tokenRequests, count);
  await agent.get("/auth/install").query({ code: "101", state }).expect(303);
  await agent.get("/auth/install").query({ code: "101", state }).expect(400);
  assert.equal(tokenRequests, count + 1);
});

test("expired OAuth state cannot exchange a code", async () => {
  const agent = request.agent(app);
  const { response, state } = await beginLogin(agent);
  const id = sessionIdOf(cookieOf(response));
  const saved = await callStore("get", id);
  saved.oauthState.createdAt = Date.now() - 6 * 60 * 1000;
  await callStore("set", id, saved);
  const count = tokenRequests;
  await agent.get("/auth/install").query({ code: "101", state }).expect(400);
  assert.equal(tokenRequests, count);
});

test("failed and malformed OAuth responses never authenticate or expose secrets", async () => {
  for (const code of ["rejected", "malformed"]) {
    const agent = request.agent(app);
    const { state } = await beginLogin(agent);
    const response = await agent.get("/auth/install").query({ code, state }).expect(400);
    assert.doesNotMatch(response.text, /oauth-secret|test-client-secret/);
    await agent.get("/auth/session").expect(401);
    await agent.get("/auth/install").query({ code: "101", state }).expect(400);
  }
});

test("product routes require a valid session and reject another store with 403", async () => {
  await login("202");
  const { agent, current } = await login("101");
  const count = productRequests.length;
  for (const [method, route] of [["get", "products"], ["get", "products/total"], ["post", "products"], ["delete", "products/1"]]) {
    await request(app)[method](`/101/${route}`).expect(401);
    await agent[method](`/202/${route}`).set("Origin", frontend).set("X-CSRF-Token", current.body.csrf_token).expect(403);
  }
  assert.equal(productRequests.length, count);
  await agent.get("/0/products").expect(400);
  await agent.get("/9007199254740992/products").expect(400);
  await agent.delete("/101/products/0").expect(400);
  await agent.delete("/101/products/9007199254740992").expect(400);
  await agent.delete("/101/products/..%2F..%2F202%2Fproducts%2F1").expect(400);
  await agent.get("/101/products").expect(200);
  const total = await agent.get("/101/products/total").expect(200);
  assert.equal(total.body.total, 1);
  await agent.post("/101/products").set("Origin", frontend).set("X-CSRF-Token", current.body.csrf_token).expect(201);
  await agent.delete("/101/products/1").set("Origin", frontend).set("X-CSRF-Token", current.body.csrf_token).expect(200);
  for (const item of productRequests.slice(count)) {
    assert.equal(item.authorization, "Bearer oauth-secret-101");
    assert.match(item.url, /^\/101\/products/);
  }
});

test("Tiendanube API client only attaches the token of a well-formed store path", async () => {
  await login("101");
  const { tiendanubeApiClient } = require("../src/config/tiendanube-api.client");
  const count = productRequests.length;
  for (const url of ["products", "/101/products", "101abc/products", "0/products", "9007199254740992/products"]) {
    await assert.rejects(tiendanubeApiClient.get(url), (error) => error.statusCode === 400);
  }
  assert.equal(productRequests.length, count);
});

test("writes and logout require both CSRF token and the configured frontend origin", async () => {
  const { agent, current } = await login();
  const count = productRequests.length;
  for (const [method, route] of [["post", "/101/products"], ["delete", "/101/products/1"], ["post", "/auth/logout"]]) {
    await agent[method](route).set("Origin", frontend).expect(403);
    await agent[method](route).set("Origin", frontend).set("X-CSRF-Token", "b".repeat(64)).expect(403);
    await agent[method](route).set("X-CSRF-Token", current.body.csrf_token).expect(403);
    await agent[method](route).set("Origin", "https://attacker.example").set("X-CSRF-Token", current.body.csrf_token).expect(403);
  }
  assert.equal(productRequests.length, count);
});

test("logout destroys the server session and rejects replay of its cookie", async () => {
  const { agent, response, current } = await login();
  const logout = await agent.post("/auth/logout").set("Origin", frontend).set("X-CSRF-Token", current.body.csrf_token).expect(204);
  assert.match(logout.headers["set-cookie"][0], /Expires=Thu, 01 Jan 1970/);
  await agent.get("/auth/session").expect(401);
  await request(app).get("/auth/session").set("Cookie", cookieOf(response)).expect(401);
});

for (const [method, route, status] of [["get", "/auth/login", 302], ["post", "/auth/login", 200], ["get", "/auth/install?code=unbound", 303]]) {
  test(`restarting an active session through ${method.toUpperCase()} ${route} requires confirmation`, async () => {
    const { response, current } = await login();
    const cookie = cookieOf(response);
    const id = sessionIdOf(cookie);
    const original = await callStore("get", id);
    const count = tokenRequests;
    for (const headers of [
      {},
      { Origin: frontend },
      { "X-CSRF-Token": current.body.csrf_token },
      { Origin: frontend, "X-CSRF-Token": "b".repeat(64) },
      { Origin: "https://attacker.example", "X-CSRF-Token": current.body.csrf_token },
    ]) {
      const denied = await request(app)[method](route).set("Cookie", cookie).set(headers).expect(403);
      assert.equal(denied.headers["set-cookie"], undefined);
      const saved = await callStore("get", id);
      assert.equal(saved.userId, original.userId);
      assert.equal(saved.authenticatedAt, original.authenticatedAt);
      assert.equal(saved.csrfToken, original.csrfToken);
      assert.equal(saved.oauthState, undefined);
      await request(app).get("/auth/session").set("Cookie", cookie).expect(200);
    }
    assert.equal(tokenRequests, count);
    const confirmed = await request(app)[method](route).set("Cookie", cookie).set("Origin", frontend)
      .set("X-CSRF-Token", current.body.csrf_token).expect(status);
    await request(app).get("/auth/session").set("Cookie", cookie).expect(401);
    await request(app).get("/auth/session").set("Cookie", cookieOf(confirmed)).expect(401);
  });

  test(`logout cannot be undone by an overlapping ${method.toUpperCase()} ${route}`, async () => {
    const { response, current } = await login();
    const cookie = cookieOf(response);
    const id = sessionIdOf(cookie);
    const get = store.get;
    let resume;
    let loaded;
    const waiting = new Promise((resolve) => { loaded = resolve; });
    let pending;
    try {
      // Hold the session snapshot loaded before logout, then resume login after deletion.
      store.get = (sessionId, callback) => {
        if (sessionId !== id || resume) return get.call(store, sessionId, callback);
        get.call(store, sessionId, (error, saved) => {
          resume = () => {
            resume = () => {};
            callback(error, saved);
          };
          loaded();
        });
      };
      pending = request(app)[method](route).set("Cookie", cookie).set("Origin", frontend)
        .set("X-CSRF-Token", current.body.csrf_token).then((result) => result);
      await waiting;
      await request(app).post("/auth/logout").set("Cookie", cookie).set("Origin", frontend)
        .set("X-CSRF-Token", current.body.csrf_token).expect(204);
      await request(app).get("/auth/session").set("Cookie", cookie).expect(401);
      resume();
      const restarted = await pending;
      const newCookie = cookieOf(restarted);
      assert.notEqual(newCookie, cookie);
      assert.ok(!await callStore("get", id));
      await request(app).get("/auth/session").set("Cookie", cookie).expect(401);
      await request(app).get("/auth/session").set("Cookie", newCookie).expect(401);
      const saved = await callStore("get", sessionIdOf(newCookie));
      assert.equal(saved.userId, undefined);
      assert.equal(saved.authenticatedAt, undefined);
      assert.equal(saved.csrfToken, undefined);
      const authorizationUrl = restarted.headers.location || restarted.body.authorization_url;
      const state = new URL(authorizationUrl).searchParams.get("state");
      const installed = await request(app).get("/auth/install").set("Cookie", newCookie)
        .query({ code: "101", state }).expect(303);
      await request(app).get("/auth/session").set("Cookie", cookieOf(installed)).expect(200);
      await request(app).get("/auth/session").set("Cookie", cookie).expect(401);
    } finally {
      store.get = get;
      if (resume) resume();
      if (pending) await pending;
    }
  });
}

test("sessions have an absolute lifetime and reject tampered cookies", async () => {
  const { agent, response } = await login();
  const cookie = cookieOf(response);
  const id = sessionIdOf(cookie);
  const saved = await callStore("get", id);
  saved.authenticatedAt = Date.now() - 9 * 60 * 60 * 1000;
  await callStore("set", id, saved);
  await agent.get("/auth/session").expect(401);
  await agent.get("/101/products").expect(401);
  await request(app).get("/auth/session").set("Cookie", `${cookie}tampered`).expect(401);
});

test("expired sessions can restart anonymous login without CSRF confirmation", async () => {
  for (const route of ["/auth/login", "/auth/install?code=unbound"]) {
    const { response } = await login();
    const cookie = cookieOf(response);
    const id = sessionIdOf(cookie);
    const saved = await callStore("get", id);
    saved.authenticatedAt = Date.now() - 9 * 60 * 60 * 1000;
    await callStore("set", id, saved);
    const restarted = await request(app).get(route).set("Cookie", cookie).expect(route === "/auth/login" ? 302 : 303);
    assert.notEqual(cookieOf(restarted), cookie);
    await request(app).get("/auth/session").set("Cookie", cookieOf(restarted)).expect(401);
  }
});

test("CORS allows credentials only for the configured frontend", async () => {
  const response = await request(app).options("/auth/login").set("Origin", frontend).set("Access-Control-Request-Method", "POST").expect(204);
  assert.equal(response.headers["access-control-allow-origin"], frontend);
  assert.equal(response.headers["access-control-allow-credentials"], "true");
  await request(app).post("/auth/login").expect(403);
  await request(app).post("/auth/login").set("Origin", "https://attacker.example").expect(403);
});

test("session-store failures deny access without leaking internal error details", async () => {
  const { agent } = await login();
  const get = store.get;
  const count = productRequests.length;
  try {
    store.get = (_id, callback) => callback(new Error("internal-session-secret"));
    const response = await agent.get("/101/products").expect(500);
    assert.doesNotMatch(response.text, /internal-session-secret/);
    assert.equal(productRequests.length, count);
  } finally {
    store.get = get;
  }
});

test("HTTPS sessions use Secure cookies and reject unsafe configuration", async () => {
  const { createApp } = require("../src/app");
  const { getSessionConfig } = require("../src/config/session");
  const originalSecret = process.env.SESSION_SECRET;
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => getSessionConfig(), /HTTPS/);
    process.env.FRONTEND_URL = "https://app.example.test";
    process.env.SESSION_SECRET = "";
    assert.throws(() => getSessionConfig(), /SESSION_SECRET/);
    process.env.SESSION_SECRET = originalSecret;
    process.env.TRUST_PROXY = "loopback";
    const secureApp = createApp(store);
    const response = await request(secureApp).get("/auth/login").set("X-Forwarded-Proto", "https").expect(302);
    assert.match(response.headers["set-cookie"][0], /; Secure/);
    assert.match(response.headers["set-cookie"][0], /; HttpOnly/);
    assert.equal(response.headers["referrer-policy"], "no-referrer");
  } finally {
    process.env.NODE_ENV = "test";
    process.env.FRONTEND_URL = frontend;
    process.env.SESSION_SECRET = originalSecret;
    delete process.env.TRUST_PROXY;
  }
});
