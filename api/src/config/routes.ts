import { Router } from "express";
import { AuthenticationController } from "@features/auth";
import { ProductController } from "@features/product";
import { checkUserCredentialsMiddleware } from "@middlewares";
import { requireSession, requireFrontendOrigin, requireCsrf, requireLoginConfirmation } from "../middlewares/session.middleware";
import { HttpErrorException } from "@utils";

const routes = Router();
routes.get("/auth/install", (req, res, next) => {
  if (req.query.state === undefined) return requireLoginConfirmation(req, res, next);
  next();
}, AuthenticationController.install);
routes.get("/auth/login", requireLoginConfirmation, AuthenticationController.login);
routes.post("/auth/login", requireFrontendOrigin, requireLoginConfirmation, AuthenticationController.login);
routes.get("/auth/session", requireSession, AuthenticationController.session);
routes.post("/auth/logout", requireSession, requireCsrf, AuthenticationController.logout);
routes.param("user_id", checkUserCredentialsMiddleware);
routes.param("id", (_req, _res, next, id: string) => {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    return next(new HttpErrorException("Invalid product ID").setStatusCode(400));
  }
  next();
});
routes.post("/:user_id/products", requireCsrf, ProductController.create);
routes.get("/:user_id/products/total", ProductController.getTotal);
routes.get("/:user_id/products", ProductController.getAll);
routes.delete("/:user_id/products/:id", requireCsrf, ProductController.delete);

export default routes;
