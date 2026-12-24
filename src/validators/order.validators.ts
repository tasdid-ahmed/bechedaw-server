import { z } from "zod";

const phone = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^(\+?88)?01[3-9]\d{8}$/, "Enter a valid Bangladeshi mobile number"));

// There is no amount here on purpose: the price is always read from the database.
export const createOrderSchema = z.object({
  listingId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid listing id"),
  shippingAddress: z.object({
    fullName: z.string().trim().min(2, "Enter the receiver's name").max(60),
    phone,
    address: z.string().trim().min(5, "Enter the full address").max(200),
    city: z.string().trim().min(2, "Enter the city or district").max(60),
  }),
});

export const checkoutSchema = z.object({ orderId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid order id") });

const reason = z.string({ error: "Please give a reason" }).trim().min(10, "Write at least 10 characters").max(500);
export const refundRequestSchema = z.object({ reason });
export const rejectRefundSchema = z.object({ reason });

export type ShippingAddress = z.infer<typeof createOrderSchema>["shippingAddress"];
