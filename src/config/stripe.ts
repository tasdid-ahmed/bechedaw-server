import Stripe from "stripe";
import { ApiError } from "../utils/ApiError.js";
import { env } from "./env.js";

let client: Stripe | undefined;

export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiError(503, "Payments are not configured on the server", "PAYMENTS_NOT_CONFIGURED");
  }
  client ??= new Stripe(env.STRIPE_SECRET_KEY);
  return client;
}

// Stripe accepts at most eight digits, counted in the smallest unit (paisa or cents).
const MAX_UNIT_AMOUNT = 99_999_999;

/**
 * Prices are stored in BDT. Cards are charged in BDT too, unless USD_BDT_RATE is set:
 * then the charge is in USD at that fixed rate. The order always keeps the BDT amount.
 */
export function chargeFor(amountBdt: number) {
  const rate = env.USD_BDT_RATE;
  const unitAmount = Math.round((rate ? amountBdt / rate : amountBdt) * 100);
  if (unitAmount > MAX_UNIT_AMOUNT) {
    throw new ApiError(400, "This price is too high to pay online", "AMOUNT_NOT_PAYABLE");
  }
  return { currency: rate ? "usd" : "bdt", unitAmount };
}
