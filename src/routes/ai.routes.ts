import { Router } from "express";
import { chatLimiter } from "../middlewares/rateLimit.js";
import { chat } from "../services/assistant.service.js";
import { chatSchema } from "../validators/ai.validators.js";

export const aiRouter = Router();

// Open to visitors too. Who is asking is not needed, so it is never passed on.
aiRouter.post("/chat", chatLimiter, async (req, res) => {
  res.json({ success: true, data: await chat(chatSchema.parse(req.body)) });
});
