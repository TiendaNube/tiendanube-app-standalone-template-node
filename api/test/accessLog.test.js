const assert = require("assert").strict;
const morgan = require("morgan");
const { accessLogFormat } = require("../src/accessLog");

const format = morgan.compile(accessLogFormat);
const tokens = Object.assign(Object.create(morgan), {
  status: () => "200",
  res: () => "42",
  "response-time": () => "3.000",
});

for (const [url, path] of [
  ["/auth/install?code=fake-code&state=fake-state", "/auth/install"],
  ["/auth/install?state=fake-state&code=first&code=second", "/auth/install"],
  ["/products", "/products"],
]) {
  const line = format(tokens, { method: "GET", url, originalUrl: url }, {});
  assert.equal(line, `GET ${path} 200 42 - 3.000 ms`);
}
