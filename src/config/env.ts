import "dotenv/config";
import { z } from "zod";

// Empty values in .env (e.g. KEY=) count as "not set" instead of failing validation.
const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalNumber = z.preprocess(emptyToUndefined, z.coerce.number().positive().optional());

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(5000),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1),
  CLIENT_URL: z.url().transform((url) => url.replace(/\/+$/, "")),
  IMGBB_API_KEY: optionalString,
  STRIPE_SECRET_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
  GEMINI_API_KEY: optionalString,
  GEMINI_MODEL: optionalString,
  RESERVATION_MINUTES: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(30)),
  USD_BDT_RATE: optionalNumber,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;