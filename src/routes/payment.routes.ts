import { Router } from "express";
import { env } from "../config/env.js";
import { requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { handleCallback, listPayments, startCheckout } from "../services/payment.service.js";
import { toObjectId } from "../utils/objectId.js";
import { paymentListOptions } from "../utils/orderQuery.js";
import { checkoutSchema } from "../validators/order.validators.js";

export const paymentRouter = Router();

// The webhook is mounted in app.ts, because it needs the raw request body.

// Opened by the buyer's browser when Stripe sends it back, so there is no token here.
// It trusts nothing from the address except the session id, which is looked up at Stripe.
paymentRouter.get("/callback", async (req, res) => {
  const sessionId = typeof req.query.session_id === "string" ? req.query.session_id.slice(0, 200) : undefined;
  res.redirect(303, `${env.CLIENT_URL}${await handleCallback(sessionId)}`);
});

paymentRouter.use(verifyToken);

paymentRouter.post("/checkout", requireRole("user", "seller"), async (req, res) => {
  const { orderId } = checkoutSchema.parse(req.body);
  const apiOrigin = `${req.protocol}://${req.get("host")}`;
  const data = await startCheckout(req.user!, toObjectId(orderId, "order id"), apiOrigin);
  res.json({ success: true, data });
});

paymentRouter.get("/mine", async (req, res) => {
  const { items, meta } = await listPayments({
    filter: { buyerId: req.user!.objectId, status: { $in: ["paid", "refunded"] } },
    ...paymentListOptions(req.query),
  });
  res.json({ success: true, data: items, meta });
});
