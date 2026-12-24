import { Router } from "express";
import { getDb } from "../config/db.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { adminRouter } from "./admin.routes.js";
import { aiRouter } from "./ai.routes.js";
import { analyticsRouter } from "./analytics.routes.js";
import { categoryRouter } from "./category.routes.js";
import { listingRouter } from "./listing.routes.js";
import { notificationRouter } from "./notification.routes.js";
import { orderRouter } from "./order.routes.js";
import { paymentRouter } from "./payment.routes.js";
import { profileRouter } from "./profile.routes.js";
import { reviewRouter, sellerReviewRouter } from "./review.routes.js";
import { sellerRouter } from "./seller.routes.js";
import { sellerApplicationRouter } from "./sellerApplication.routes.js";
import { uploadRouter } from "./upload.routes.js";
import { wishlistRouter } from "./wishlist.routes.js";

export const router = Router();

router.get("/health", async (_req, res) => {
  let database = "connected";
  try {
    await (await getDb()).command({ ping: 1 });
  } catch {
    database = "unreachable";
  }
  res.json({ success: true, message: "Bechedaw API is running", database, time: new Date().toISOString() });
});

router.get("/me", verifyToken, (req, res) => {
  const { objectId: _objectId, ...user } = req.user!;
  res.json({ success: true, data: user });
});

router.use("/uploads", uploadRouter);
router.use("/categories", categoryRouter);
router.use("/seller-applications", sellerApplicationRouter);
router.use("/notifications", notificationRouter);
router.use("/listings", listingRouter);
router.use("/orders", orderRouter);
router.use("/payments", paymentRouter);
router.use("/reviews", reviewRouter);
router.use("/sellers", sellerReviewRouter);
router.use("/wishlist", wishlistRouter);
router.use("/profile", profileRouter);
router.use("/analytics", analyticsRouter);
router.use("/ai", aiRouter);
router.use("/seller", sellerRouter);
router.use("/admin", adminRouter);
