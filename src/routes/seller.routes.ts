import { Router } from "express";
import { requireApprovedSeller } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { deliverOrder, listSales, shipOrder } from "../services/order.service.js";
import { listPayments } from "../services/payment.service.js";
import {
  createListing,
  deleteListing,
  getMyListing,
  listMyListings,
  updateListing,
} from "../services/sellerListing.service.js";
import { LISTING_STATUSES } from "../utils/constants.js";
import { toObjectId } from "../utils/objectId.js";
import { orderListOptions, paymentListOptions } from "../utils/orderQuery.js";
import { parsePagination } from "../utils/pagination.js";
import { queryText } from "../utils/query.js";
import { createListingSchema, updateListingSchema } from "../validators/listing.validators.js";

export const sellerRouter = Router();
sellerRouter.use(verifyToken, requireApprovedSeller);

sellerRouter.get("/listings", async (req, res) => {
  const { items, meta } = await listMyListings(req.user!, {
    status: LISTING_STATUSES.find((status) => status === req.query.status),
    q: queryText(req.query.q),
    ...parsePagination(req.query),
  });
  res.json({ success: true, data: items, meta });
});

sellerRouter.get("/listings/:id", async (req, res) => {
  res.json({ success: true, data: await getMyListing(req.user!, toObjectId(req.params.id, "listing id")) });
});

sellerRouter.post("/listings", async (req, res) => {
  const data = await createListing(req.user!, createListingSchema.parse(req.body));
  res.status(201).json({ success: true, message: "Listing submitted for approval", data });
});

sellerRouter.patch("/listings/:id", async (req, res) => {
  const id = toObjectId(req.params.id, "listing id");
  const data = await updateListing(req.user!, id, updateListingSchema.parse(req.body));
  res.json({ success: true, message: "Listing updated and sent for approval", data });
});

sellerRouter.delete("/listings/:id", async (req, res) => {
  const data = await deleteListing(req.user!, toObjectId(req.params.id, "listing id"));
  res.json({ success: true, message: "Listing deleted", data });
});

sellerRouter.get("/sales", async (req, res) => {
  const { items, meta } = await listSales(req.user!, orderListOptions(req.query));
  res.json({ success: true, data: items, meta });
});

sellerRouter.get("/payments", async (req, res) => {
  const filter = { sellerId: req.user!.objectId, status: { $in: ["paid", "refunded"] } };
  const { items, meta } = await listPayments({ filter, ...paymentListOptions(req.query) });
  res.json({ success: true, data: items, meta });
});

sellerRouter.patch("/orders/:id/ship", async (req, res) => {
  const data = await shipOrder(req.user!, toObjectId(req.params.id, "order id"));
  res.json({ success: true, message: "Order marked as shipped", data });
});

sellerRouter.patch("/orders/:id/deliver", async (req, res) => {
  const data = await deliverOrder(req.user!, toObjectId(req.params.id, "order id"), "seller");
  res.json({ success: true, message: "Order marked as delivered", data });
});
