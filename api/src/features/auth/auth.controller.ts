import { NextFunction, Request, Response } from "express";
import { StatusCode } from "@utils";
import { AuthService } from "@features/auth";
import { getSessionConfig, SESSION_COOKIE_NAME } from "../../config/session";

class AuthenticationController {
  async install(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<Response | void> {
    try {
      // Store-initiated installations have no state. Discard that code and
      // start a browser-bound authorization before creating a session.
      if (req.query.state === undefined) {
        return res.redirect(303, await AuthService.login(req));
      }
      await AuthService.install(req);
      return res.redirect(303, getSessionConfig().frontendUrl.toString());
    } catch (e) {
      return next(e);
    }
  }
  async login(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<Response | void> {
    try {
      const authorizationUrl = await AuthService.login(req);
      if (req.method === "GET") {
        return res.redirect(302, authorizationUrl);
      }
      return res.status(StatusCode.OK).json({ authorization_url: authorizationUrl });
    } catch (e) {
      return next(e);
    }
  }

  session(req: Request, res: Response): Response {
    return res.status(StatusCode.OK).json({
      authenticated: true,
      user_id: req.session.userId,
      csrf_token: req.session.csrfToken,
    });
  }

  async logout(req: Request, res: Response, next: NextFunction): Promise<Response | void> {
    try {
      await AuthService.logout(req);
      const { maxAge, ...cookie } = getSessionConfig().cookie;
      res.clearCookie(SESSION_COOKIE_NAME, cookie);
      return res.status(204).send();
    } catch (e) {
      return next(e);
    }
  }
}

export default new AuthenticationController();
