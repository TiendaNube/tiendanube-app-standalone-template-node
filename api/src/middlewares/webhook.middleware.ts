import { createHmac, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

export const verifyWebhook: RequestHandler = (req, res, next) => {
  const secret = process.env.CLIENT_SECRET;
  const signature = req.get("x-linkedstore-hmac-sha256");
  if (!secret || !Buffer.isBuffer(req.body) || !signature ||
      signature.length !== 64 || /[^0-9a-f]/.test(signature)) {
    res.sendStatus(401);
    return;
  }

  const expected = createHmac("sha256", secret).update(req.body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
    res.sendStatus(401);
    return;
  }
  next();
};
