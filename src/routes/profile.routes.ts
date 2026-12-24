import { Router } from "express";
import { verifyToken } from "../middlewares/verifyToken.js";
import { getProfile, updateProfile } from "../services/profile.service.js";
import { updateProfileSchema } from "../validators/profile.validators.js";

export const profileRouter = Router();
profileRouter.use(verifyToken);

profileRouter.get("/", async (req, res) => {
  res.json({ success: true, data: await getProfile(req.user!) });
});

profileRouter.patch("/", async (req, res) => {
  const data = await updateProfile(req.user!, updateProfileSchema.parse(req.body));
  res.json({ success: true, message: "Profile updated", data });
});
