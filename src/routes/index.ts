import { Router } from "express";
import { getDb } from "../config/db.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { uploadRouter } from "./upload.routes.js";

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

// Phase 1+ routers are mounted here.
router.use("/uploads", uploadRouter);