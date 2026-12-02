import { NextFunction, Request, Response } from "express";
import { HttpErrorException } from "@utils";
import { requireSession } from "./session.middleware";

export const checkUserCredentialsMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
  user_id: string
): Response | void => {
  requireSession(req, res, (error) => {
    if (error) return next(error);
    if (!/^[1-9]\d*$/.test(user_id) || !Number.isSafeInteger(Number(user_id))) {
      return next(new HttpErrorException("Invalid store ID").setStatusCode(400));
    }
    if (Number(user_id) !== req.session.userId) {
      return next(new HttpErrorException("Store not found").setStatusCode(404));
    }
    return next();
  });
};
