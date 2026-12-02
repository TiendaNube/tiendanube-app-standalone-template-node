import { NextFunction, Request, Response } from "express";
import { HttpErrorException } from "@utils";
import { userRepository } from "@repository";
import { getSessionConfig, SESSION_MAX_AGE } from "../config/session";
import { matchesToken } from "../utils/matches-token";

export const requireSession = (req: Request, _res: Response, next: NextFunction): void => {
  const { userId, authenticatedAt } = req.session;
  if (!Number.isSafeInteger(userId) || !userId || userId < 1 ||
    !authenticatedAt || Date.now() - authenticatedAt >= SESSION_MAX_AGE) {
    return next(new HttpErrorException("Authentication required").setStatusCode(401));
  }
  try {
    const credentials = userRepository.findOne(userId);
    if (!credentials.access_token) {
      throw new Error("Missing credentials");
    }
  } catch (e) {
    return next(new HttpErrorException("Authentication required").setStatusCode(401));
  }
  next();
};

export const requireFrontendOrigin = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.get("Origin") !== getSessionConfig().frontendUrl.origin) {
    return next(new HttpErrorException("Origin not allowed").setStatusCode(403));
  }
  next();
};

export const requireCsrf = (req: Request, res: Response, next: NextFunction): void => {
  if (!matchesToken(req.get("X-CSRF-Token"), req.session.csrfToken)) {
    return next(new HttpErrorException("Invalid CSRF token").setStatusCode(403));
  }
  requireFrontendOrigin(req, res, next);
};

export const requireLoginConfirmation = (req: Request, res: Response, next: NextFunction): void => {
  requireSession(req, res, (error) => {
    if (error instanceof HttpErrorException && error.statusCode === 401) return next();
    if (error) return next(error);
    requireCsrf(req, res, next);
  });
};
