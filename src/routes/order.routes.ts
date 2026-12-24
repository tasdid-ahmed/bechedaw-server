import { Router } from "express";
import { requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { cancelOrder, createOrder, deliverOrder, getOrder, listMyOrders } from "../services/order.service.js";
import { requestRefund } from "../services/refund.service.js";
import { toObjectId } from "../utils/objectId.js";
import { orderListOptions } from "../utils/orderQuery.js";
import { createOrderSchema, refundRequestSchema } from "../validators/order.validators.js";

export const orderRouter = Router();
orderRouter.use(verifyToken);

// Sellers can buy from other sellers. Admins only manage orders.
const buyersOnly = requireRole("user", "seller");

orderRouter.post("/", buyersOnly, async (req, res) => {
  const { listingId, shippingAddress } = createOrderSchema.parse(req.body);
  const data = await createOrder(req.user!, toObjectId(listingId, "listing id"), shippingAddress);
  res.status(201).json({ success: true, message: "Order created", data });
});

orderRouter.get("/mine", buyersOnly, async (req, res) => {
  const { items, meta } = await listMyOrders(req.user!, orderListOptions(req.query));
  res.json({ success: true, data: items, meta });
});

// The buyer, the seller or an admin. The service checks which one it is.
orderRouter.get("/:id", async (req, res) => {
  res.json({ success: true, data: await getOrder(req.user!, toObjectId(req.params.id, "order id")) });
});

orderRouter.patch("/:id/cancel", async (req, res) => {
  const data = await cancelOrder(req.user!, toObjectId(req.params.id, "order id"));
  res.json({ success: true, message: "Order cancelled", data });
});

orderRouter.patch("/:id/deliver", async (req, res) => {
  const data = await deliverOrder(req.user!, toObjectId(req.params.id, "order id"), "buyer");
  res.json({ success: true, message: "Order marked as delivered", data });
});

orderRouter.post("/:id/refund-request", async (req, res) => {
  const { reason } = refundRequestSchema.parse(req.body);
  const data = await requestRefund(req.user!, toObjectId(req.params.id, "order id"), reason);
  res.status(201).json({ success: true, message: "Refund requested", data });
});
