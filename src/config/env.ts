import "dotenv/config";
import { z } from "zod";

// Empty values in .env (e.g. KEY=) count as "not set" instead of failing validation.
const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalNumber = z.preprocess(emptyToUndefined, z.coerce.number().positive().optional());
const requiredString = z.preprocess(emptyToUndefined, z.string({ error: "is required" }));

// Must equal the client's BETTER_AUTH_URL: it is the CORS origin and the JWT issuer/audience.
// On Vercel it must be https, which also catches a local value pasted by mistake.
const originPattern = process.env.VERCEL ? /^https:\/\/[^/\s]+$/ : /^https?:\/\/[^/\s]+$/;
const siteOrigin = requiredString
  .transform((url) => url.replace(/\/+$/, ""))
  .refine((url) => originPattern.test(url), "must be the client's address only, like https://your-client.vercel.app");

const schema = z.object({
  NODE_ENV: z.preprocess(emptyToUndefined, z.enum(["development", "production", "test"]).default("development")),
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(5000)),
  MONGODB_URI: requiredString,
  MONGODB_DB: requiredString,
  CLIENT_URL: siteOrigin,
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
  const problems = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
  console.error(`Invalid environment variables (see .env.example):\n${problems.join("\n")}`);
  process.exit(1);
}

export const env = parsed.data;