import { Router } from "express";
import { requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { createReview, listMyReviews, listSellerReviews, listTestimonials } from "../services/review.service.js";
import { toObjectId } from "../utils/objectId.js";
import { parsePagination } from "../utils/pagination.js";
import { createReviewSchema } from "../validators/review.validators.js";

export const reviewRouter = Router();

reviewRouter.get("/testimonials", async (_req, res) => {
  res.json({ success: true, data: await listTestimonials() });
});

// Sellers can buy from other sellers, so they can review too.
reviewRouter.use(verifyToken, requireRole("user", "seller"));

reviewRouter.get("/mine", async (req, res) => {
  const { items, meta } = await listMyReviews(req.user!, parsePagination(req.query));
  res.json({ success: true, data: items, meta });
});

reviewRouter.post("/", async (req, res) => {
  const { orderId, ...input } = createReviewSchema.parse(req.body);
  const data = await createReview(req.user!, toObjectId(orderId, "order id"), input);
  res.status(201).json({ success: true, message: "Review published", data });
});

/** Public. Every item is sold once, so reviews say something about the seller rather than about one listing. */
export const sellerReviewRouter = Router();

sellerReviewRouter.get("/:id/reviews", async (req, res) => {
  const { items, meta } = await listSellerReviews(toObjectId(req.params.id, "seller id"), parsePagination(req.query, 5));
  res.json({ success: true, data: items, meta });
});
