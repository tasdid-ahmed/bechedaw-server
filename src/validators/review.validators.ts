import { z } from "zod";

// Seller, reviewer and listing are not accepted here: they always come from the order.
export const createReviewSchema = z.object({
  orderId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid order id"),
  rating: z.number({ error: "Choose 1 to 5 stars" }).int("Choose 1 to 5 stars").min(1, "Choose 1 to 5 stars").max(5, "Choose 1 to 5 stars"),
  comment: z.string({ error: "Please write a comment" }).trim().min(10, "Write at least 10 characters").max(500),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;
