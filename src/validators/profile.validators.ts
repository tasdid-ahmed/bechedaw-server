import { z } from "zod";
import { imgbbUrl, mobileNumber } from "./common.js";

/** An empty text clears the field. */
const clearable = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), schema.nullable()).optional();

// Everything else (role, email, seller status, ban) is dropped by the schema and can never be changed here.
export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(60).optional(),
    image: imgbbUrl.nullable().optional(),
    phone: clearable(mobileNumber),
    address: clearable(z.string().trim().min(5, "Enter the full address").max(200)),
    businessName: z.string().trim().min(2, "Business name must be at least 2 characters").max(80).optional(),
    businessDescription: z.string().trim().min(10, "Description must be at least 10 characters").max(500).optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), "Nothing to update");

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
