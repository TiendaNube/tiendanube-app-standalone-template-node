# Nuvemshop react api template for External Apps

## Introduction

This API serves as an example and provides a solution for application authentication and efficient product management within a Nuvemshop/Tiendanube store.

With this API, developers can authenticate their applications and keep OAuth credentials on the server. The `db.json` file is a local development store: never serve it over HTTP or commit it. Replace it with a protected database before production. Product operations require a browser session belonging to the requested store.

By using this product management API, developers gain insights into Nuvemshop/Tiendanube ecommerce solutions, empowering them to build scalable custom applications for the platform.

Explore the features, endpoints, and usage examples provided in this [link](https://dev.nuvemshop.com.br/en/docs/getting-started#nuvemshop-api) to unlock the full potential of the Product Management API for effective product management in Nuvemshop/Tiendanube stores.

## Configuring environment variables

To successfully integrate with our apis, it is necessary to make some settings in the `.env` environment variables file, for this it is necessary to rename the `.env.example` file to `.env` in the root of the `api` folder.

```bash
# Port where the backend will run
PORT=8000

NODE_ENV=development
FRONTEND_URL=http://localhost:5173
SESSION_SECRET=<random-secret-at-least-32-bytes>
TOKEN_ENCRYPTION_KEY=<64-hex-characters>
# Required outside development/test; optional locally
REDIS_URL=
# Trusted reverse-proxy IPs/subnets, if used
TRUST_PROXY=

# for latam https://www.tiendanube.com/apps/authorize/token
# for BR https://www.nuvemshop.com.br/apps/authorize/token
TIENDANUBE_AUTENTICATION_URL=https://www.tiendanube.com/apps/authorize/token

# for latam https://api.tiendanube.com/v1
# for br https://api.nuvemshop.com.br/v1
TIENDANUBE_API_URL=https://api.nuvemshop.com.br/v1

# App settings
# You client secret for app
CLIENT_SECRET=

# You app id
CLIENT_ID=

# Your Partners Portal account email
CLIENT_EMAIL=
```

The API initializes an empty `db.json` in the `api` folder if it does not exist.

Generate `SESSION_SECRET` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Generate `TOKEN_ENCRYPTION_KEY` the same way, with a different value. OAuth access tokens are encrypted with AES-256-GCM before being written to `db.json`, and the file is created with `0600` permissions. Keep the key outside the repository; rotating it requires stores to authenticate again.
The API refuses to start without it. Use Node.js 22.13 or later for the Redis session adapter.

In production, set `NODE_ENV=production`, an HTTPS `FRONTEND_URL`, and `REDIS_URL`.
Sessions use Redis; an in-memory store is only permitted in development/test and
is cleared on restart. The frontend and API must be on the same site for the
`SameSite=Lax` cookie (prefer one origin with an API reverse proxy). An unrelated
frontend domain is not supported by this cookie policy. `FRONTEND_URL` is the
fixed destination after authentication and its origin is the only allowed CORS origin.

Cookies are `HttpOnly`, host-only, and `Secure`. HTTP cookies are only allowed
for a localhost frontend in explicit development/test mode. When terminating TLS
at a reverse proxy, set `TRUST_PROXY` to that proxy's IP/subnet and prevent direct
access to the API. Authenticated sessions expire after eight hours, even with activity.

## Integrated Authentication with the Application Template

For even simpler authentication and onboarding, we've developed a template focused on your app's user interface. To get started, simply follow the detailed guide provided at [README.md](https://github.com/TiendaNube/tiendanube-app-standalone-template-react/blob/main/README.md). This will make the authentication process smoother and more efficient.

### Frontend session contract

The pinned frontend submodule uses browser sessions, as implemented in
[frontend PR #1](https://github.com/TiendaNube/tiendanube-app-standalone-template-react/pull/1).
Deploy the compatible frontend and backend together. Older frontends that expect
an OAuth object in `localStorage` are incompatible; the backend never returns the
OAuth token or scopes.

| Endpoint | Contract |
| --- | --- |
| `GET /auth/login` | Start anonymous login through a top-level browser navigation. Sets the session cookie and redirects to Nuvemshop with a random `state`. An active session requires confirmation as described below. |
| `POST /auth/login` | Alternative for a UI button: send the configured `Origin` and credentials; receive `{ authorization_url }`, then navigate the browser to it. An active session also requires `X-CSRF-Token`. This does not authenticate an existing database record. |
| `GET /auth/install?code=...&state=...` | Backend OAuth callback. Checks the browser-bound state (valid for five minutes), exchanges the code server-side, rotates the session, and redirects to `FRONTEND_URL`. |
| `GET /auth/session` | Returns `{ authenticated: true, user_id, csrf_token }` for a valid session, or `401`. `user_id` identifies the store. |
| `POST /auth/logout` | Requires the session, configured `Origin`, and `X-CSRF-Token`; destroys the server session and clears the cookie. Returns `204`. |

Starting a new authorization while authenticated replaces the current session.
Both login routes and `/auth/install` without `state` require the configured
`Origin` and current `X-CSRF-Token` before replacing an active session. A plain
GET link returns `403` and preserves that session. Use a deliberate frontend
action with `POST /auth/login` to send these headers. Anonymous and expired
sessions can still start login through a top-level GET without CSRF headers.

Use Axios `withCredentials: true` (or fetch `credentials: "include"`) for API
requests. Send the `csrf_token` from `/auth/session` as `X-CSRF-Token` on product
creation, deletion, and logout. Keep session metadata in React state; on reload,
query `/auth/session` again. Remove the legacy `localStorage` key `auth`, and never
store an OAuth token in `localStorage` or `sessionStorage`.

Product URLs remain `/:user_id/products`, `/:user_id/products/total`, and
`/:user_id/products/:id`. Requests without a valid session return `401`; another
store returns `404`; writes with a missing/invalid CSRF token or origin return `403`.

## Authentication through the API Template

To authenticate your app exclusively through the API Template, regardless of the Frontend Template, you need to make a modification to your app's redirect URL in the Partner Portal to the API URL and then install it from a store .

1. Access the application details page in the Partner Portal.
   ![App details](./docs/my-new-app.png "App details")

2. Navigate to the basic data edit card.
   ![App basic data](./docs/card-basic-data.png "App basic data")

3. You will find the card dedicated to your app URLs.
4. Change the "Redirect URL after installation" field to the address where your API is running, along with the path `/auth/install`, for example: http://localhost:8000/auth/install.

Start a login by navigating to your API's `/auth/login`. Nuvemshop returns the
authorization `code` and `state` to `/auth/install`. The backend exchanges the
code, persists credentials privately, and redirects to `FRONTEND_URL` with a
session cookie. Tokens are never included in that redirect or its response body.

An installation started directly from the store may arrive without `state`.
The backend discards that unbound code and starts a new authorization with a
browser-bound state. A supplied but invalid, expired, or replayed state is rejected;
start login again. OAuth query parameters are omitted from API access logs.

## Limitations and Considerations

- The development-only `db.json` file stores encrypted credentials by store ID; credentials saved in plaintext by earlier versions are encrypted in place when the API starts. Copies or backups of the old file still hold plaintext tokens: delete them and revoke those tokens if the file may have been exposed; authenticating the same store replaces its credentials. Redis stores browser sessions, not OAuth tokens. Use a protected, shared credential database for production/multiple API processes.
- It is necessary to rename the `.env-example` file to `.env` and configure the environment variables with the requested values; otherwise, it will not work.
- If you don't change the redirect URL in the Partners Portal to the port where the project is running, it won't be possible to authenticate the app or access the Product API.
- For the Product API to work, the app must have `Write products` permission. [Learn more about permissions](https://dev.nuvemshop.com.br/en/docs/developer-tools/nuvemshop-api#accessing-the-product-api)

## Validation

From the repository root, run `corepack yarn workspace api typecheck` and
`corepack yarn workspace api test`. Tests use a temporary credential database and
a local mock OAuth/API server; no real store or credentials are used.

To exercise the same suite with Redis, set `TEST_REDIS_URL` to a disposable Redis
instance: `TEST_REDIS_URL=redis://localhost:6379 corepack yarn workspace api test`.
Only the test session prefix is cleared. The default suite uses an in-memory store.

## References and Additional Resources

- [Authentication](https://dev.nuvemshop.com.br/en/docs/applications/authentication)
- [Nuvemshop/Tiendanube API - Product](https://dev.nuvemshop.com.br/en/docs/developer-tools/nuvemshop-api#accessing-the-product-api)
- If you have any questions or need further assistance, please don't hesitate to reach out to us through the Help section of the Partners Portal.
