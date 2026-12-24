import { rateLimit } from "express-rate-limit";
import { ApiError } from "../utils/ApiError.js";

/** Every chat message costs AI quota, so each visitor gets ten a minute. */
export const chatLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new ApiError(429, "That was a lot of messages. Please wait a minute and try again.", "RATE_LIMITED")),
});
