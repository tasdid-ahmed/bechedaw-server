import { ObjectId, type Document } from "mongodb";
import { getDb } from "../config/db.js";
import { chargeFor } from "../config/stripe.js";
import { env } from "../config/env.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, type OrderStatus } from "../utils/constants.js";
import { containsText, pageMeta } from "../utils/query.js";
import { withId } from "../utils/serialize.js";
import type { ShippingAddress } from "../validators/order.validators.js";
import { publicListingFilter } from "./listing.helpers.js";
import {
  NOT_UNDER_REVIEW,
  WAS_PAID,
  inTransaction,
  notifyAboutOrder,
  orderActions,
  orderCollections,
  timelineEntry,
  type Viewer,
} from "./order.helpers.js";
import { closePendingOrder, expireStaleOrders } from "./settlement.service.js";

const withPerson = (field: "buyer" | "seller") => [
  {
    $lookup: {
      from: COLLECTIONS.users,
      localField: `${field}Id`,
      foreignField: "_id",
      pipeline: [{ $project: { name: 1, businessName: 1, email: 1 } }],
      as: field,
    },
  },
  { $set: { [field]: { $first: `$${field}` } } },
];
const withDetails = [
  ...withPerson("buyer"),
  ...withPerson("seller"),
  {
    $lookup: {
      from: COLLECTIONS.reviews,
      localField: "_id",
      foreignField: "orderId",
      pipeline: [{ $project: { _id: 0, rating: 1, comment: 1, createdAt: 1, isRemoved: 1 } }],
      as: "review",
    },
  },
  { $set: { review: { $first: "$review" } } },
];

/** The order as one person may see it. Emails go to admins, and to both sides once the order is paid (`contact`). */
function present(order: Document, viewer: Viewer, contact = false) {
  const { stripeSessionId: _stripeSessionId, buyer, seller, review, ...rest } = withId(order);
  const email = (person?: Document) => (contact || viewer === "admin" ? { email: person?.email } : {});
  return {
    ...rest,
    buyer: { id: order.buyerId, name: buyer?.name ?? "Deleted user", ...email(buyer) },
    seller: { id: order.sellerId, name: seller?.businessName || seller?.name || "Deleted user", ...email(seller) },
    // A removed review is no longer shown to the seller it was about.
    review: review && !(review.isRemoved && viewer === "seller") ? review : null,
    viewer,
    actions: orderActions(order, viewer),
  };
}

/** Finds the order and decides in which role this user may see it. Everyone else gets 403. */
async function findForUser(user: AuthUser, id: ObjectId, as?: Viewer) {
  const { orders } = await orderCollections();
  await expireStaleOrders({ _id: id });
  const order = await orders.findOne({ _id: id });
  if (!order) throw new ApiError(404, "Order not found", "NOT_FOUND");
  const viewer: Viewer | null = user.objectId.equals(order.buyerId)
    ? "buyer"
    : user.objectId.equals(order.sellerId)
      ? "seller"
      : user.role === "admin"
        ? "admin"
        : null;
  if (!viewer || (as && viewer !== as)) throw new ApiError(403, "This is not your order", "FORBIDDEN");
  return { order, viewer };
}

export async function getOrder(user: AuthUser, id: ObjectId) {
  const { viewer } = await findForUser(user, id);
  const { orders, payments } = await orderCollections();
  const [[order], payment] = await Promise.all([
    orders.aggregate([{ $match: { _id: id } }, ...withDetails]).toArray(),
    payments.findOne(
      { orderId: id, status: { $in: ["paid", "refunded"] } },
      { projection: { _id: 0, transactionId: 1, amount: 1, method: 1, status: 1, paidAt: 1, refundedAt: 1 } },
    ),
  ]);
  return { ...present(order!, viewer, order!.paymentStatus !== "unpaid"), payment };
}

/** Reserves the item for this buyer and creates the unpaid order. The amount is the listing's price in the database. */
export async function createOrder(buyer: AuthUser, listingId: ObjectId, shippingAddress: ShippingAddress) {
  await expireStaleOrders({ listingId });
  const { orders, listings } = await orderCollections();
  const visible = await publicListingFilter();
  const listing = await listings.findOne({ ...visible, _id: listingId, status: { $in: ["approved", "sold"] } });
  if (!listing) throw new ApiError(404, "This listing is no longer available", "NOT_FOUND");
  if (buyer.objectId.equals(listing.sellerId)) throw new ApiError(409, "You cannot buy your own listing", "OWN_LISTING");
  if (listing.status === "sold") throw new ApiError(409, "This item has already been sold", "LISTING_SOLD");
  chargeFor(listing.price); // refuses a price that cards cannot pay, before anything is reserved

  // Coming back to an item they already reserved: keep that order, with the latest address.
  const resume = () =>
    orders.findOneAndUpdate(
      { listingId, buyerId: buyer.objectId, status: "pending" },
      { $set: { shippingAddress, updatedAt: new Date() } },
    );
  const open = await resume();
  if (open) return getOrder(buyer, open._id);

  const now = new Date();
  const orderId = new ObjectId();
  const reservedUntil = new Date(now.getTime() + env.RESERVATION_MINUTES * 60_000);
  const created = await inTransaction(async (tx) => {
    // Of all buyers who click at the same moment, only one finds the item without a reservation.
    const { matchedCount } = await listings.updateOne(
      { ...visible, _id: listingId, price: listing.price, reservation: null },
      { $set: { reservation: { orderId, until: reservedUntil } } },
      { session: tx },
    );
    if (matchedCount === 0) return false;
    await orders.insertOne(
      {
        _id: orderId,
        buyerId: buyer.objectId,
        sellerId: listing.sellerId,
        listingId,
        listingSnapshot: { title: listing.title, image: listing.images[0], price: listing.price },
        amount: listing.price,
        status: "pending" satisfies OrderStatus,
        paymentStatus: "unpaid",
        shippingAddress,
        timeline: [timelineEntry("pending", "buyer")],
        refundRequest: null,
        cancelReason: null,
        stripeSessionId: null,
        reservedUntil,
        createdAt: now,
        updatedAt: now,
      },
      { session: tx },
    );
    return true;
  });
  if (created) return getOrder(buyer, orderId);

  // A double click by the same buyer ends up here too: the first click made the order.
  const own = await resume();
  if (own) return getOrder(buyer, own._id);
  throw new ApiError(409, "Another buyer is paying for this item. Please check again in a while.", "LISTING_RESERVED");
}

const wrongStatus = (message: string) => new ApiError(409, message, "INVALID_ORDER_STATUS");

export async function cancelOrder(buyer: AuthUser, id: ObjectId) {
  const { order } = await findForUser(buyer, id, "buyer");
  if (order.status !== "pending") throw wrongStatus("Only an unpaid order can be cancelled");
  const result = await closePendingOrder(order, "buyer");
  if (result?.paymentStatus === "paid") throw new ApiError(409, "This order is already paid", "ALREADY_PAID");
  if (result?.status !== "cancelled") throw wrongStatus("This order is being paid right now. Please try again.");
  return getOrder(buyer, id);
}

/** Moves a paid order one step further. The filter makes sure each step happens once. */
async function advance(user: AuthUser, id: ObjectId, as: "buyer" | "seller", from: OrderStatus, to: OrderStatus) {
  const { order } = await findForUser(user, id, as);
  const now = new Date();
  const { orders } = await orderCollections();
  const updated = await orders.findOneAndUpdate(
    { _id: id, status: from, ...NOT_UNDER_REVIEW },
    { $set: { status: to, updatedAt: now }, $push: { timeline: timelineEntry(to, as) } as Document },
  );
  if (!updated) {
    throw wrongStatus(
      ["pending", "approved"].includes(order.refundRequest?.status)
        ? "A refund request for this order is being reviewed"
        : `This order cannot be marked as ${to} now`,
    );
  }
  return order;
}

export async function shipOrder(seller: AuthUser, id: ObjectId) {
  const order = await advance(seller, id, "seller", "confirmed", "shipped");
  await notifyAboutOrder(order.buyerId, id, {
    type: "order",
    title: "Your order is on its way",
    message: `"${order.listingSnapshot.title}" was shipped. Mark it as delivered once you have it.`,
  });
  return getOrder(seller, id);
}

export async function deliverOrder(user: AuthUser, id: ObjectId, as: "buyer" | "seller") {
  const order = await advance(user, id, as, "shipped", "delivered");
  await notifyAboutOrder(as === "buyer" ? order.sellerId : order.buyerId, id, {
    type: "order",
    title: "Order delivered",
    message: `The ${as} marked "${order.listingSnapshot.title}" as delivered.`,
  });
  return getOrder(user, id);
}

export type OrderListOptions = {
  status?: string;
  paymentStatus?: string;
  refund?: boolean;
  from?: Date;
  to?: Date;
  q?: string;
  page: number;
  limit: number;
  skip: number;
};

/** Matches the short order number shown to people (the end of the id) as well as the full id. */
const idContains = (q: string) => ({
  $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: q.replace(/^#/, ""), options: "i" } },
});
const looksLikeId = (q: string) => /^#?[a-f\d]{4,24}$/i.test(q);

async function listOrders(base: Document, viewer: Viewer, options: OrderListOptions) {
  await expireStaleOrders(base);
  const { orders } = await orderCollections();
  const filter: Document = {};
  if (options.status) filter.status = options.status;
  if (options.paymentStatus) filter.paymentStatus = options.paymentStatus;
  if (options.refund) filter["refundRequest.status"] = "pending";
  if (options.from || options.to) {
    filter.createdAt = { ...(options.from ? { $gte: options.from } : {}), ...(options.to ? { $lt: options.to } : {}) };
  }
  if (options.q) {
    const text = containsText(options.q);
    filter.$or = [{ "listingSnapshot.title": text }];
    if (looksLikeId(options.q)) filter.$or.push(idContains(options.q));
    if (viewer === "admin") {
      const people = await (await getDb())
        .collection(COLLECTIONS.users)
        .distinct("_id", { $or: [{ name: text }, { email: text }, { businessName: text }] });
      filter.$or.push({ buyerId: { $in: people } }, { sellerId: { $in: people } });
    }
  }

  // Combined with $and, so a filter from the URL can only narrow what this person may see.
  const match = { $and: [base, filter] };
  const [items, total] = await Promise.all([
    orders
      .aggregate([
        { $match: match },
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: options.skip },
        { $limit: options.limit },
        ...withDetails,
      ])
      .toArray(),
    orders.countDocuments(match),
  ]);
  return { items: items.map((order) => present(order, viewer)), meta: pageMeta(total, options.page, options.limit) };
}

export const listMyOrders = (buyer: AuthUser, options: OrderListOptions) =>
  listOrders({ buyerId: buyer.objectId }, "buyer", options);

/** Orders the seller received. */
export const listSales = (seller: AuthUser, options: OrderListOptions) =>
  listOrders({ sellerId: seller.objectId, ...WAS_PAID }, "seller", options);

/** Every order, or only those of one seller or buyer. */
export const listAllOrders = (options: OrderListOptions, people: { sellerId?: ObjectId; buyerId?: ObjectId } = {}) =>
  listOrders(people, "admin", options);
