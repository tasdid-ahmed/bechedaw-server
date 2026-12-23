import { Router } from "express";
import { requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { getMyApplication, submitApplication } from "../services/sellerApplication.service.js";
import { applicationSchema } from "../validators/sellerApplication.validators.js";

export const sellerApplicationRouter = Router();
sellerApplicationRouter.use(verifyToken, requireRole("user", "seller"));

sellerApplicationRouter.post("/", async (req, res) => {
  const input = applicationSchema.parse(req.body);
  const data = await submitApplication(req.user!, input);
  res.status(201).json({ success: true, message: "Application submitted", data });
});

sellerApplicationRouter.get("/me", async (req, res) => {
  res.json({ success: true, data: await getMyApplication(req.user!) });
});