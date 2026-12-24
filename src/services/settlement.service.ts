import type { Document } from "mongodb";
import type Stripe from "stripe";
import { getStripe } from "../config/stripe.js";
import { ApiError } from "../utils/ApiError.js";
import { inTransaction, notifyAboutOrder, orderCollections, orderNumber, timelineEntry } from "./order.helpers.js";

/*
 * Everything that ends the "waiting for payment" state of an order lives here: paid, cancelled or expired.
 * The Stripe callback, the webhook and a second buyer may all arrive at the same moment, so every function
 * is safe to repeat and only changes an order that is still pending.
 */

const paymentIntentId = (session: Stripe.Checkout.Session) =>
  typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

/** Returns the full amount to the card. Stripe itself refuses a second refund, which counts as done. */
export async function refundCharge(paymentIntent: string) {
  try {
    return (await getStripe().refunds.create({ payment_intent: paymentIntent })).id;
  } catch (error) {
    if ((error as { code?: string }).code === "charge_already_refunded") return null;
    throw error;
  }
}

/** Money for an order that no longer waits for it (cancelled, or paid by another session) goes straight back. */
async function returnLatePayment(session: Stripe.Checkout.Session, payment: Document) {
  const intent = paymentIntentId(session);
  if (payment.status === "refunded" || !intent) return;
  const refundId = await refundCharge(intent);
  const { payments } = await orderCollections();
  const { modifiedCount } = await payments.updateOne(
    { _id: payment._id, status: { $ne: "refunded" } },
    {
      $set: {
        status: "refunded",
        transactionId: intent,
        paymentIntentId: intent,
        refundedAt: new Date(),
        ...(refundId ? { refundId } : {}),
      },
    },
  );
  if (modifiedCount === 1) {
    await notifyAboutOrder(payment.buyerId, payment.orderId, {
      type: "payment",
      title: "Payment returned",
      message: `Order ${orderNumber(payment.orderId)} was already closed, so your payment was refunded in full.`,
    });
  }
}

/**
 * Confirms the order behind a Checkout Session that Stripe says is paid.
 * Pass only a session that was just read from Stripe. Returns the order, or null when nothing was paid.
 */
export async function settleSession(session: Stripe.Checkout.Session): Promise<Document | null> {
  if (session.payment_status !== "paid") return null;
  const { orders, payments, listings } = await orderCollections();
  const payment = await payments.findOne({ stripeSessionId: session.id });
  if (!payment) return null;
  if (session.amount_total !== payment.charge.unitAmount || session.currency !== payment.charge.currency) {
    throw new Error(`Stripe session ${session.id} does not match the amount we asked for`);
  }

  const now = new Date();
  const intent = paymentIntentId(session);
  const confirmed = await inTransaction(async (tx) => {
    const order = await orders.findOneAndUpdate(
      { _id: payment.orderId, status: "pending", stripeSessionId: session.id },
      {
        $set: { status: "confirmed", paymentStatus: "paid", paidAt: now, reservedUntil: null, updatedAt: now },
        $push: { timeline: timelineEntry("confirmed", "system") } as Document,
      },
      { session: tx, returnDocument: "after" },
    );
    if (!order) return null;
    await payments.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: "paid",
          transactionId: intent ?? session.id,
          paymentIntentId: intent,
          paidAt: now,
          gatewayResponse: {
            sessionId: session.id,
            paymentIntentId: intent,
            paymentStatus: session.payment_status,
            amountTotal: session.amount_total,
            currency: session.currency,
          },
        },
      },
      { session: tx },
    );
    await listings.updateOne(
      { _id: order.listingId },
      { $set: { status: "sold", isFeatured: false, reservation: null, updatedAt: now } },
      { session: tx },
    );
    return order;
  });

  if (confirmed) {
    const item = `"${confirmed.listingSnapshot.title}"`;
    await Promise.all([
      notifyAboutOrder(confirmed.sellerId, confirmed._id, {
        type: "order",
        title: "New order",
        message: `${item} was bought and paid for. Please ship it.`,
      }),
      notifyAboutOrder(confirmed.buyerId, confirmed._id, {
        type: "payment",
        title: "Payment successful",
        message: `Your order for ${item} is confirmed.`,
      }),
    ]);
    return confirmed;
  }

  const order = await orders.findOne({ _id: payment.orderId });
  const settledBefore = order?.stripeSessionId === session.id && order.paymentStatus !== "unpaid";
  if (!settledBefore) await returnLatePayment(session, payment);
  return order;
}

const providerError = () =>
  new ApiError(502, "We couldn't reach the payment provider. Please try again.", "PAYMENT_PROVIDER_ERROR");

/** Reads a payment page from Stripe. Null when this Stripe account does not know it, e.g. after changing accounts. */
export async function readSession(id: string): Promise<Stripe.Checkout.Session | null> {
  try {
    return await getStripe().checkout.sessions.retrieve(id);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if ((error as { code?: string }).code === "resource_missing") return null;
    console.error("Could not read a payment page:", error);
    throw providerError();
  }
}

/** Closes the Stripe page, so an order we cancel cannot be paid afterwards. */
async function closeSession(id: string) {
  try {
    return await getStripe().checkout.sessions.expire(id);
  } catch {
    // Stripe refuses to expire a page that was already paid or expired. Find out which.
    const session = await readSession(id);
    if (session?.status === "open") throw providerError();
    return session;
  }
}

/** Ends an unpaid order and frees its listing. If it turns out to be paid, it is confirmed instead. */
export async function closePendingOrder(order: Document, cancelReason: "buyer" | "expired") {
  if (order.stripeSessionId) {
    const session = await closeSession(order.stripeSessionId);
    if (session?.payment_status === "paid") return settleSession(session);
  }

  const { orders, payments, listings } = await orderCollections();
  const now = new Date();
  const cancelled = await inTransaction(async (tx) => {
    const result = await orders.findOneAndUpdate(
      { _id: order._id, status: "pending", stripeSessionId: order.stripeSessionId ?? null },
      {
        $set: { status: "cancelled", cancelReason, reservedUntil: null, updatedAt: now },
        $push: { timeline: timelineEntry("cancelled", cancelReason === "buyer" ? "buyer" : "system") } as Document,
      },
      { session: tx, returnDocument: "after" },
    );
    if (!result) return null;
    await payments.updateMany({ orderId: order._id, status: "pending" }, { $set: { status: "failed" } }, { session: tx });
    await listings.updateOne(
      { _id: order.listingId, "reservation.orderId": order._id },
      { $set: { reservation: null } },
      { session: tx },
    );
    return result;
  });
  return cancelled ?? orders.findOne({ _id: order._id });
}

/**
 * Cancels unpaid orders whose reservation has run out. Called before anything that depends on them,
 * so no background job is needed. An order that cannot be checked with Stripe right now stays reserved.
 */
export async function expireStaleOrders(filter: Document) {
  const { orders } = await orderCollections();
  const stale = await orders
    .find({ ...filter, status: "pending", reservedUntil: { $lte: new Date() } })
    .limit(10)
    .toArray();
  await Promise.all(
    stale.map((order) =>
      closePendingOrder(order, "expired").catch((error) => console.error(`Could not close order ${order._id}:`, error)),
    ),
  );
}
