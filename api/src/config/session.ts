import "express-session";

export const SESSION_COOKIE_NAME = "app_session";
export const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;
export const OAUTH_STATE_MAX_AGE = 5 * 60 * 1000;

declare module "express-session" {
  interface SessionData {
    userId?: number;
    authenticatedAt?: number;
    csrfToken?: string;
    oauthState?: { value: string; createdAt: number };
  }
}

export const getSessionConfig = () => {
  const secret = process.env.SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret.trim()) < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 bytes");
  }

  const frontendUrl = new URL(process.env.FRONTEND_URL || "");
  const development = ["development", "test"].includes(process.env.NODE_ENV || "");
  const localHttp = development && frontendUrl.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(frontendUrl.hostname);

  if ((frontendUrl.protocol !== "https:" && !localHttp) ||
    frontendUrl.username || frontendUrl.password || frontendUrl.search || frontendUrl.hash) {
    throw new Error("FRONTEND_URL must use HTTPS (HTTP localhost is allowed in development)");
  }

  const cookie = {
    httpOnly: true,
    secure: !localHttp,
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };

  return { secret, frontendUrl, development, cookie };
};
