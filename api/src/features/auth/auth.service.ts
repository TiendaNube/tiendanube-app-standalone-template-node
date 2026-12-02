import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { Request } from "express";
import { BadRequestException } from "@utils";
import InstallAppService from "./install-app.service";
import { matchesToken } from "../../utils/matches-token";
import { OAUTH_STATE_MAX_AGE, SESSION_MAX_AGE } from "../../config/session";

class AuthService {
    async login(req: Request): Promise<string> {
        // A delayed login must never save authentication from a logged-out session.
        await promisify(req.session.regenerate).call(req.session);
        const state = randomBytes(32).toString("hex");
        req.session.oauthState = { value: state, createdAt: Date.now() };
        await promisify(req.session.save).call(req.session);

        const url = new URL(
            `/apps/${process.env.CLIENT_ID}/authorize`,
            process.env.TIENDANUBE_AUTENTICATION_URL
        );
        url.searchParams.set("state", state);
        return url.toString();
    }

    async install(req: Request): Promise<void> {
        const { code, state } = req.query;
        const pending = req.session.oauthState;
        if (!pending || !matchesToken(state, pending.value) ||
            Date.now() - pending.createdAt > OAUTH_STATE_MAX_AGE) {
            throw new BadRequestException("Invalid or expired OAuth state; start login again");
        }
        if (typeof code !== "string" || !code || code.length > 2048 || /[\x00-\x20\x7f]/.test(code)) {
            throw new BadRequestException("Invalid authorization code");
        }

        delete req.session.oauthState;
        await promisify(req.session.save).call(req.session);
        const credentials = await InstallAppService.install(code);

        await promisify(req.session.regenerate).call(req.session);
        req.session.userId = credentials.user_id;
        req.session.authenticatedAt = Date.now();
        req.session.csrfToken = randomBytes(32).toString("hex");
        req.session.cookie.maxAge = SESSION_MAX_AGE;
        await promisify(req.session.save).call(req.session);
    }

    async logout(req: Request): Promise<void> {
        await promisify(req.session.destroy).call(req.session);
    }
}

export default new AuthService();
