import { Router } from "express";
import { requireApprovedSeller, requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { adminAnalytics, buyerAnalytics, sellerAnalytics } from "../services/analytics.service.js";

export const analyticsRouter = Router();
analyticsRouter.use(verifyToken);

analyticsRouter.get("/user", requireRole("user", "seller"), async (req, res) => {
  res.json({ success: true, data: await buyerAnalytics(req.user!) });
});

analyticsRouter.get("/seller", requireApprovedSeller, async (req, res) => {
  res.json({ success: true, data: await sellerAnalytics(req.user!) });
});

analyticsRouter.get("/admin", requireRole("admin"), async (_req, res) => {
  res.json({ success: true, data: await adminAnalytics() });
});
