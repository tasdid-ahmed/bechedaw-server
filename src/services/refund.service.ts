import type { Document, ObjectId } from "mongodb";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { inTransaction, notifyAboutOrder, orderCollections, orderNumber, timelineEntry } from "./order.helpers.js";
import { getOrder } from "./order.service.js";
import { notifyAdmins } from "./notification.service.js";
import { refundCharge } from "./settlement.service.js";

const REFUNDABLE = { $in: ["confirmed", "shipped"] };

export async function requestRefund(buyer: AuthUser, id: ObjectId, reason: string) {
  const { viewer, status, refundRequest } = (await getOrder(buyer, id)) as Document;
  if (viewer !== "buyer") throw new ApiError(403, "Only the buyer can ask for a refund", "FORBIDDEN");
  const alreadyAsked = new ApiError(409, "You already asked for a refund for this order", "REFUND_ALREADY_REQUESTED");
  if (refundRequest) throw alreadyAsked;
  if (!REFUNDABLE.$in.includes(status)) {
    throw new ApiError(409, "Only a paid order that is not delivered yet can be refunded", "INVALID_ORDER_STATUS");
  }

  const { orders } = await orderCollections();
  const order = await orders.findOneAndUpdate(
    { _id: id, status: REFUNDABLE, refundRequest: null },
    { $set: { refundRequest: { status: "pending", reason, requestedAt: new Date() }, updatedAt: new Date() } },
  );
  if (!order) throw alreadyAsked;
  await notifyAdmins({
    type: "order",
    title: "Refund requested",
    message: `The buyer of order ${orderNumber(id)} ("${order.listingSnapshot.title}") asked for a refund.`,
    link: `/dashboard/admin/orders/${id}`,
  });
  return getOrder(buyer, id);
}

const nothingToReview = () => new ApiError(409, "This order has no open refund request", "NO_REFUND_REQUEST");

/**
 * Pays the buyer back, then closes the order and puts the item back on sale.
 * The request is marked "approved" before the money moves, so nobody can reject or ship it in between.
 * If the server stops half way, approving again finishes the job without paying twice.
 */
export async function approveRefund(admin: AuthUser, id: ObjectId) {
  const { orders, payments, listings } = await orderCollections();
  const claimed = await orders.findOneAndUpdate(
    { _id: id, status: REFUNDABLE, "refundRequest.status": { $in: ["pending", "approved"] } },
    { $set: { "refundRequest.status": "approved", "refundRequest.reviewedAt": new Date() } },
  );
  if (!claimed) throw nothingToReview();

  const payment = await payments.findOne({ orderId: id, status: { $in: ["paid", "refunded"] } });
  let refundId: string | null = null;
  try {
    if (!payment?.paymentIntentId) throw new Error(`Order ${id} has no payment to refund`);
    refundId = await refundCharge(payment.paymentIntentId);
  } catch (error) {
    console.error("Refund failed:", error);
    await orders.updateOne({ _id: id, status: REFUNDABLE }, { $set: { "refundRequest.status": "pending" } });
    throw new ApiError(502, "The payment provider refused the refund. Nothing was changed.", "REFUND_FAILED");
  }

  const now = new Date();
  const order = await inTransaction(async (tx) => {
    const updated = await orders.findOneAndUpdate(
      { _id: id, status: REFUNDABLE },
      {
        $set: { status: "refunded", paymentStatus: "refunded", "refundRequest.status": "approved", updatedAt: now },
        $push: { timeline: timelineEntry("refunded", "admin") } as Document,
      },
      { session: tx },
    );
    if (!updated) return null;
    await payments.updateOne(
      { _id: payment._id },
      { $set: { status: "refunded", refundedAt: now, ...(refundId ? { refundId } : {}) } },
      { session: tx },
    );
    await listings.updateOne(
      { _id: updated.listingId, status: "sold" },
      { $set: { status: "approved", updatedAt: now } },
      { session: tx },
    );
    return updated;
  });

  if (order) {
    const item = `"${order.listingSnapshot.title}"`;
    await Promise.all([
      notifyAboutOrder(order.buyerId, id, {
        type: "payment",
        title: "Refund approved",
        message: `Your payment for ${item} was refunded. Banks usually need 5 to 10 days to show it.`,
      }),
      notifyAboutOrder(order.sellerId, id, {
        type: "order",
        title: "Order refunded",
        message: `The order for ${item} was refunded. The listing is on sale again.`,
      }),
    ]);
  }
  return getOrder(admin, id);
}

export async function rejectRefund(admin: AuthUser, id: ObjectId, reason: string) {
  const { orders } = await orderCollections();
  const order = await orders.findOneAndUpdate(
    { _id: id, status: REFUNDABLE, "refundRequest.status": "pending" },
    {
      $set: {
        "refundRequest.status": "rejected",
        "refundRequest.rejectionReason": reason,
        "refundRequest.reviewedAt": new Date(),
        updatedAt: new Date(),
      },
    },
  );
  if (!order) throw nothingToReview();
  await notifyAboutOrder(order.buyerId, id, {
    type: "order",
    title: "Refund request declined",
    message: `Your refund request for "${order.listingSnapshot.title}" was declined. Reason: ${reason}`,
  });
  return getOrder(admin, id);
}
