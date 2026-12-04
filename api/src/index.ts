import session from "express-session";
import { createClient } from "redis";
// @ts-ignore
import dotenv from "dotenv";
import path from "node:path";
dotenv.config({
  path: path.resolve(".env"),
});

import { createApp } from "./app";
import { getSessionConfig } from "./config/session";
import { getTokenEncryptionKey } from "./utils/token-cipher";
import { userRepository } from "./repository";

const port = process.env.PORT || 7200;
const start = async () => {
  const config = getSessionConfig();
  getTokenEncryptionKey();
  userRepository.encryptLegacyCredentials();
  let store: session.Store;
  if (process.env.REDIS_URL) {
    const { RedisStore } = await import("connect-redis");
    const client = createClient({ url: process.env.REDIS_URL });
    client.on("error", () => console.error("Session store unavailable"));
    await client.connect();
    store = new RedisStore({ client, prefix: `app:${process.env.CLIENT_ID}:sessions:` });
  } else {
    if (!config.development) {
      throw new Error("REDIS_URL is required outside development and test");
    }
    store = new session.MemoryStore();
  }
  createApp(store).listen(port, () => {
    console.log(`Server started on port ${port}`);
  });
};

start().catch(() => {
  console.error("Unable to start API: check session, token encryption configuration and Redis availability");
  process.exitCode = 1;
});
