import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS } from "../utils/constants.js";
import { containsText, pageMeta } from "../utils/query.js";
import type { CreateReviewInput } from "../validators/review.validators.js";
import { notifyAboutOrder } from "./order.helpers.js";

type Paging = { page: number; limit: number; skip: number };
/** Who reads the review: its writer, any visitor, or an admin. Each sees a little more or less. */
type Reader = "writer" | "public" | "admin";

const reviewsCollection = async () => (await getDb()).collection(COLLECTIONS.reviews);

const withPerson = (field: "reviewer" | "seller") => [
  {
    $lookup: {
      from: COLLECTIONS.users,
      localField: `${field}Id`,
      foreignField: "_id",
      pipeline: [{ $project: { name: 1, businessName: 1, image: 1, email: 1 } }],
      as: field,
    },
  },
  { $set: { [field]: { $first: `$${field}` } } },
];

/** The item comes from the order's snapshot, so it is still there after the listing is gone. */
const withDetails = [
  {
    $lookup: {
      from: COLLECTIONS.orders,
      localField: "orderId",
      foreignField: "_id",
      pipeline: [{ $project: { _id: 0, title: "$listingSnapshot.title", image: "$listingSnapshot.image" } }],
      as: "item",
    },
  },
  { $set: { item: { $first: "$item" } } },
  ...withPerson("reviewer"),
  ...withPerson("seller"),
];

function present(review: Document, reader: Reader) {
  const { _id, orderId, sellerId, rating, comment, createdAt, isRemoved, item, reviewer, seller } = review;
  const writer = { name: reviewer?.name ?? "Deleted user", image: reviewer?.image ?? null };
  const visible = { id: _id, rating, comment, createdAt, item };
  if (reader === "public") return { ...visible, reviewer: writer };
  return {
    ...visible,
    orderId,
    isRemoved: isRemoved === true,
    seller: { id: sellerId, name: seller?.businessName || seller?.name || "Deleted user" },
    ...(reader === "admin" ? { reviewer: { ...writer, email: reviewer?.email } } : {}),
  };
}

async function listReviews(match: Document, reader: Reader, { page, limit, skip }: Paging) {
  const reviews = await reviewsCollection();
  const [items, total] = await Promise.all([
    reviews
      .aggregate([{ $match: match }, { $sort: { createdAt: -1, _id: -1 } }, { $skip: skip }, { $limit: limit }, ...withDetails])
      .toArray(),
    reviews.countDocuments(match),
  ]);
  return { items: items.map((review) => present(review, reader)), meta: pageMeta(total, page, limit) };
}

export async function createReview(buyer: AuthUser, orderId: ObjectId, input: Omit<CreateReviewInput, "orderId">) {
  const order = await (await getDb()).collection(COLLECTIONS.orders).findOne({ _id: orderId });
  if (!order) throw new ApiError(404, "Order not found", "NOT_FOUND");
  if (!buyer.objectId.equals(order.buyerId)) {
    throw new ApiError(403, "You can only review items you bought", "FORBIDDEN");
  }
  if (order.status !== "delivered") {
    throw new ApiError(409, "You can leave a review once the order is delivered", "ORDER_NOT_DELIVERED");
  }

  const alreadyReviewed = () => new ApiError(409, "You already reviewed this order", "ALREADY_REVIEWED");
  const review = {
    reviewerId: buyer.objectId,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating: input.rating,
    comment: input.comment,
    isRemoved: false,
    createdAt: new Date(),
  };
  // Inserts only when this order has no review yet. The unique index on orderId covers two clicks at once.
  const { upsertedId } = await (await reviewsCollection())
    .updateOne({ orderId }, { $setOnInsert: review }, { upsert: true })
    .catch((error) => {
      throw (error as { code?: number }).code === 11000 ? alreadyReviewed() : error;
    });
  if (!upsertedId) throw alreadyReviewed();

  await notifyAboutOrder(order.sellerId, orderId, {
    type: "review",
    title: "New review",
    message: `A buyer gave you ${input.rating} out of 5 for "${order.listingSnapshot.title}".`,
  });
  return { id: upsertedId, orderId, rating: review.rating, comment: review.comment, createdAt: review.createdAt };
}

export const listMyReviews = (user: AuthUser, paging: Paging) =>
  listReviews({ reviewerId: user.objectId }, "writer", paging);

/** Average with one decimal, or null while the seller has no reviews. */
export async function sellerRating(sellerId: ObjectId): Promise<{ average: number | null; count: number }> {
  const [result] = await (await reviewsCollection())
    .aggregate([
      { $match: { sellerId, isRemoved: false } },
      { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();
  return result ? { average: Math.round(result.average * 10) / 10, count: result.count } : { average: null, count: 0 };
}

export async function listSellerReviews(sellerId: ObjectId, paging: Paging) {
  const [{ items, meta }, { average }] = await Promise.all([
    listReviews({ sellerId, isRemoved: false }, "public", paging),
    sellerRating(sellerId),
  ]);
  return { items, meta: { ...meta, average } };
}

/** The latest good reviews, for the home page. */
export async function listTestimonials(limit = 3) {
  const { items } = await listReviews({ isRemoved: false, rating: { $gte: 4 } }, "public", { page: 1, limit, skip: 0 });
  return items;
}

export async function listAllReviews(options: Paging & { rating?: number; removed?: boolean; q?: string }) {
  const filter: Document = {};
  if (options.rating) filter.rating = options.rating;
  if (options.removed !== undefined) filter.isRemoved = options.removed;
  if (options.q) {
    const db = await getDb();
    const text = containsText(options.q);
    const [people, orders] = await Promise.all([
      db.collection(COLLECTIONS.users).distinct("_id", { $or: [{ name: text }, { email: text }, { businessName: text }] }),
      db.collection(COLLECTIONS.orders).distinct("_id", { "listingSnapshot.title": text }),
    ]);
    filter.$or = [
      { comment: text },
      { orderId: { $in: orders } },
      { reviewerId: { $in: people } },
      { sellerId: { $in: people } },
    ];
  }
  return listReviews(filter, "admin", options);
}

/** Hides a review from everyone but its writer and admins. It is kept, so the same order cannot be reviewed again. */
export async function removeReview(admin: AuthUser, id: ObjectId) {
  const reviews = await reviewsCollection();
  const review = await reviews.findOneAndUpdate(
    { _id: id, isRemoved: false },
    { $set: { isRemoved: true, removedAt: new Date(), removedBy: admin.objectId } },
  );
  if (!review) {
    throw (await reviews.findOne({ _id: id }, { projection: { _id: 1 } }))
      ? new ApiError(409, "This review was already removed", "ALREADY_REMOVED")
      : new ApiError(404, "Review not found", "NOT_FOUND");
  }
  await notifyAboutOrder(review.reviewerId, review.orderId, {
    type: "review",
    title: "Your review was removed",
    message: "An administrator removed your review because it broke our rules.",
  });
  return { id: id.toString() };
}
