import { z } from "zod";

const listingId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid listing id");

const message = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    text: z.string().trim().min(1, "Please write a message").max(500, "Please keep your message under 500 characters"),
  }),
  // What the assistant said before, with the listings it showed. Prices are read from the database again.
  z.object({
    role: z.literal("assistant"),
    text: z.string().trim().max(2000),
    listingIds: z.array(listingId).max(4).optional(),
  }),
]);

export const chatSchema = z.object({
  messages: z
    .array(message)
    .min(1, "Please write a message")
    .max(20)
    .refine((messages) => messages.at(-1)?.role === "user", "The last message must be from the user"),
  /** The listing the visitor has open, if any. */
  listingId: listingId.optional(),
});

export type ChatInput = z.infer<typeof chatSchema>;
