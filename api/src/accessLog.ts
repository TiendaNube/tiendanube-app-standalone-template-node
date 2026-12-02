import morgan from "morgan";

morgan.token("request-path", (req) => req.url?.split("?", 1)[0]);

export const accessLogFormat =
  ":method :request-path :status :res[content-length] - :response-time ms";
