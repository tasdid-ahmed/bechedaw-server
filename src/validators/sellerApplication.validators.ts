import { z } from "zod";
import { httpsUrl } from "./common.js";

export const applicationSchema = z.object({
  businessName: z.string().trim().min(2, "Business name must be at least 2 characters").max(80),
  businessDescription: z.string().trim().min(10, "Description must be at least 10 characters").max(500),
  nidOrDocument: httpsUrl,
});

export const decisionSchema = z.object({ reason: z.string().trim().max(300).optional() });