import { z } from "zod";
import { httpsUrl } from "./common.js";

export const createCategorySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(40),
  description: z.string().trim().max(200).optional(),
  image: z.union([httpsUrl, z.literal(""), z.null()]).optional(),
  isActive: z.boolean().optional(),
});

export const updateCategorySchema = createCategorySchema.partial();