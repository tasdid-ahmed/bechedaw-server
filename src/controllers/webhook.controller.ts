import type { RequestHandler } from "express";
import type Stripe from "stripe";
import { env } from "../config/env.js";
import { getStripe } from "../config/stripe.js";
import { handleStripeEvent } from "../services/payment.service.js";
import { ApiError } from "../utils/ApiError.js";

/** Backup for buyers who close the tab before Stripe sends them back. The callback does the same work. */
export const stripeWebhook: RequestHandler = async (req, res) => {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new ApiError(503, "Webhook secret is not configured", "WEBHOOK_NOT_CONFIGURED");
  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string" || !Buffer.isBuffer(req.body)) {
    throw new ApiError(400, "Missing signature or raw body", "INVALID_WEBHOOK");
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(req.body, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    throw new ApiError(400, "Invalid signature", "INVALID_WEBHOOK");
  }
  // An error here answers with 500, so Stripe sends the event again later.
  await handleStripeEvent(event);
  res.json({ received: true });
};
