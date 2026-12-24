import { z } from "zod";
import { LISTING_CONDITIONS } from "../utils/constants.js";
import { imgbbUrl } from "./common.js";

export const createListingSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(100),
  description: z.string().trim().min(20, "Description must be at least 20 characters").max(2000),
  images: z.array(imgbbUrl).min(1, "Add at least one image").max(5, "You can add up to 5 images"),
  price: z.number().int("Price must be a whole number").positive("Price must be more than 0").max(100_000_000),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i, "Please choose a category"),
  condition: z.enum(LISTING_CONDITIONS),
  location: z.string().trim().min(2, "Location is required").max(80),
});

export const updateListingSchema = createListingSchema
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, "Nothing to update");

export const rejectListingSchema = z.object({
  reason: z.string({ error: "Please give a reason" }).trim().min(3, "Please give a reason").max(300),
});

export type CreateListingInput = z.infer<typeof createListingSchema>;
export type UpdateListingInput = z.infer<typeof updateListingSchema>;
