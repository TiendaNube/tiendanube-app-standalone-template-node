import express from "express";
import cors from "cors";
import morgan from "morgan";
import session from "express-session";
import { AppRoutes } from "@config";
import { beforeCheckClientMiddleware, errorHandlingMiddleware } from "@middlewares";
import { getSessionConfig, SESSION_COOKIE_NAME } from "./config/session";
import { HttpErrorException } from "@utils";
import { accessLogFormat } from "./accessLog";
import { verifyWebhook } from "./middlewares/webhook.middleware";

export const createApp = (store: session.Store) => {
  const config = getSessionConfig();
  const app = express();

  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY) {
    app.set("trust proxy", process.env.TRUST_PROXY.split(",").map((value) => value.trim()));
  }
  // OAuth codes and state must not appear in access logs.
  app.use(morgan(accessLogFormat));
  app.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const origin = req.get("Origin");
    if (origin && origin !== config.frontendUrl.origin) {
      return next(new HttpErrorException("Origin not allowed").setStatusCode(403));
    }
    next();
  });
  app.use(cors({
    origin: config.frontendUrl.origin,
    credentials: true,
    methods: ["GET", "POST", "DELETE"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token"],
  }));
  const parseWebhook = express.raw({ type: "application/json", inflate: false, limit: "100kb" });
  app.post("/webhooks", (req, res, next) => {
    parseWebhook(req, res, (error) => {
      if (error?.status >= 400 && error.status < 500) {
        res.sendStatus(error.status);
        return;
      }
      next(error);
    });
  }, verifyWebhook, (_req, res) => {
    // Process the verified event here before acknowledging it.
    res.sendStatus(200);
  });
  app.use(session({
    name: SESSION_COOKIE_NAME,
    secret: config.secret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: config.cookie,
  }));
  app.use(beforeCheckClientMiddleware);
  app.use(AppRoutes);
  app.use(errorHandlingMiddleware);

  return app;
};
