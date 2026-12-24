import { ObjectId, type Document } from "mongodb";
import type Stripe from "stripe";
import { env } from "../config/env.js";
import { chargeFor, getStripe } from "../config/stripe.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS } from "../utils/constants.js";
import { containsText, pageMeta } from "../utils/query.js";
import { withId } from "../utils/serialize.js";
import { publicListingFilter } from "./listing.helpers.js";
import { inTransaction, orderCollections } from "./order.helpers.js";
import { closePendingOrder, expireStaleOrders, readSession, settleSession } from "./settlement.service.js";

/** Stripe keeps a payment page open for 30 minutes or more. The extra minute allows for clock differences. */
const holdSeconds = () => Math.max(env.RESERVATION_MINUTES, 30) * 60 + 60;

const alreadyPaid = () => new ApiError(409, "This order is already paid", "ALREADY_PAID");

async function createSession(buyer: AuthUser, order: Document, apiOrigin: string, expiresAt: number) {
  const charge = chargeFor(order.amount);
  const orderId = order._id.toString();
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      allowed_payment_method_types: ["card"],
      // Never convert to the visitor's currency: the charge must equal the amount we store and check.
      adaptive_pricing: { enabled: false },
      customer_email: buyer.email,
      client_reference_id: orderId,
      metadata: { orderId },
      payment_intent_data: { metadata: { orderId } },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: charge.currency,
            unit_amount: charge.unitAmount,
            product_data: { name: order.listingSnapshot.title, images: [order.listingSnapshot.image] },
          },
        },
      ],
      expires_at: expiresAt,
      success_url: `${apiOrigin}/api/payments/callback?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.CLIENT_URL}/payment/cancel?order=${orderId}`,
    });
    if (!session.url) throw new Error("Stripe returned no payment page");
    return { session, url: session.url, charge };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error("Stripe checkout failed:", error);
    if ((error as { code?: string }).code === "amount_too_small") {
      throw new ApiError(400, "This price is too low to pay online", "AMOUNT_NOT_PAYABLE");
    }
    throw new ApiError(502, "We couldn't start the payment. Please try again.", "CHECKOUT_FAILED");
  }
}

/** Returns the Stripe payment page of an order. An order has one page at most, however often the buyer clicks. */
export async function startCheckout(buyer: AuthUser, orderId: ObjectId, apiOrigin: string): Promise<{ url: string }> {
  await expireStaleOrders({ _id: orderId });
  const { orders, payments, listings } = await orderCollections();
  const order = await orders.findOne({ _id: orderId });
  if (!order) throw new ApiError(404, "Order not found", "NOT_FOUND");
  if (!buyer.objectId.equals(order.buyerId)) throw new ApiError(403, "You can only pay for your own orders", "FORBIDDEN");
  if (order.paymentStatus === "paid") throw alreadyPaid();
  const closed = new ApiError(409, "This order is closed. Please start again from the listing.", "ORDER_NOT_PAYABLE");
  if (order.status !== "pending") throw closed;

  if (order.stripeSessionId) {
    const session = await readSession(order.stripeSessionId);
    if (session?.payment_status === "paid") {
      await settleSession(session);
      throw alreadyPaid();
    }
    if (session?.status === "open" && session.url) return { url: session.url };
    await closePendingOrder(order, "expired");
    throw closed;
  }

  const heldForOrder = await listings.findOne(
    { ...(await publicListingFilter()), _id: order.listingId, price: order.amount, "reservation.orderId": orderId },
    { projection: { _id: 1 } },
  );
  if (!heldForOrder) throw new ApiError(409, "This item is no longer available", "LISTING_UNAVAILABLE");

  const expiresAt = Math.floor(Date.now() / 1000) + holdSeconds();
  const { session, url, charge } = await createSession(buyer, order, apiOrigin, expiresAt);
  const reservedUntil = new Date(expiresAt * 1000);

  const saved = await inTransaction(async (tx) => {
    const { matchedCount } = await orders.updateOne(
      { _id: orderId, status: "pending", stripeSessionId: null },
      { $set: { stripeSessionId: session.id, reservedUntil, updatedAt: new Date() } },
      { session: tx },
    );
    if (matchedCount === 0) return false;
    await listings.updateOne(
      { _id: order.listingId, "reservation.orderId": orderId },
      { $set: { "reservation.until": reservedUntil } },
      { session: tx },
    );
    await payments.insertOne(
      {
        orderId,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        transactionId: session.id, // replaced by Stripe's payment id once it is paid
        stripeSessionId: session.id,
        paymentIntentId: null,
        amount: order.amount,
        charge,
        method: "card",
        status: "pending",
        gatewayResponse: null,
        createdAt: new Date(),
      },
      { session: tx },
    );
    return true;
  });
  if (saved) return { url };

  // A second click got here first, or the order was closed meanwhile. Drop this page and use the current state.
  await getStripe().checkout.sessions.expire(session.id).catch(() => undefined);
  return startCheckout(buyer, orderId, apiOrigin);
}

/** Where Stripe sends the buyer after paying. Asks Stripe what happened and returns the page to show. */
export async function handleCallback(sessionId: string | undefined): Promise<string> {
  if (!sessionId) return "/payment/cancel";
  try {
    const session = await readSession(sessionId);
    if (!session) return "/payment/cancel";
    const order = await settleSession(session);
    if (order?.paymentStatus === "paid") return `/payment/success?order=${order._id}`;
    const orderId = session.metadata?.orderId;
    return orderId && ObjectId.isValid(orderId) ? `/payment/cancel?order=${orderId}` : "/payment/cancel";
  } catch (error) {
    console.error("Payment callback failed:", error);
    return "/payment/cancel?problem=unconfirmed";
  }
}

export async function handleStripeEvent(event: Stripe.Event) {
  if (!event.type.startsWith("checkout.session.")) return;
  // The event only says that something changed. The session is read again from Stripe, so its data is current.
  const session = await readSession((event.data.object as Stripe.Checkout.Session).id);
  if (!session) return;
  if (session.payment_status === "paid") {
    await settleSession(session);
  } else if (session.status === "expired") {
    const { orders } = await orderCollections();
    const order = await orders.findOne({ stripeSessionId: session.id, status: "pending" });
    if (order) await closePendingOrder(order, "expired");
  }
}

/** Aggregation stages that add `{ id, name, email }` of the buyer or the seller. */
const person = (as: "buyer" | "seller", name: string | Document): Document[] => [
  {
    $lookup: {
      from: COLLECTIONS.users,
      localField: `${as}Id`,
      foreignField: "_id",
      pipeline: [{ $project: { _id: 0, id: "$_id", name, email: 1 } }],
      as,
    },
  },
  { $set: { [as]: { $first: `$${as}` } } },
];

/** Payment history. Pass the buyer's, the seller's or no filter; `q` finds a transaction id. */
export async function listPayments(options: {
  filter: Document;
  status?: string;
  q?: string;
  page: number;
  limit: number;
  skip: number;
  withPeople?: boolean;
}) {
  const { payments } = await orderCollections();
  // Combined with $and, so a filter from the URL can only narrow what this person may see.
  const match = {
    $and: [
      options.filter,
      options.status ? { status: options.status } : {},
      options.q ? { transactionId: containsText(options.q) } : {},
    ],
  };

  const [items, total] = await Promise.all([
    payments
      .aggregate([
        { $match: match },
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: options.skip },
        { $limit: options.limit },
        { $lookup: { from: COLLECTIONS.orders, localField: "orderId", foreignField: "_id", as: "order" } },
        { $set: { listingTitle: { $first: "$order.listingSnapshot.title" } } },
        ...(options.withPeople ? [...person("buyer", "$name"), ...person("seller", { $ifNull: ["$businessName", "$name"] })] : []),
        {
          $project: {
            orderId: 1,
            transactionId: 1,
            amount: 1,
            method: 1,
            status: 1,
            createdAt: 1,
            paidAt: 1,
            listingTitle: 1,
            buyer: 1,
            seller: 1,
          },
        },
      ])
      .toArray(),
    payments.countDocuments(match),
  ]);
  return { items: items.map(withId), meta: pageMeta(total, options.page, options.limit) };
}
