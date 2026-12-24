import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, OPEN_ORDER_STATUSES } from "../utils/constants.js";
import { withId } from "../utils/serialize.js";
import { expireStaleOrders } from "./settlement.service.js";

/**
 * The one definition of what the public can see: approved, not deleted, and the seller is not banned.
 * Banning or unbanning a seller therefore hides or restores their listings at once.
 */
export async function publicListingFilter(): Promise<Document> {
  const bannedIds = await (await getDb()).collection(COLLECTIONS.users).distinct("_id", { isBanned: true });
  return { status: "approved", isDeleted: false, sellerId: { $nin: bannedIds } };
}

/** Aggregation stages that add `category: { id, name, slug }` to each listing. */
export const withCategory = [
  {
    $lookup: {
      from: COLLECTIONS.categories,
      localField: "categoryId",
      foreignField: "_id",
      pipeline: [{ $project: { _id: 0, id: "$_id", name: 1, slug: 1 } }],
      as: "category",
    },
  },
  { $set: { category: { $first: "$category" } } },
];

/** A listing for its seller or an admin. They see that it is reserved, but not which unpaid order holds it. */
export function toManagedListing({ reservation, ...listing }: Document) {
  return { ...withId(listing), isReserved: Boolean(reservation && reservation.until > new Date()) };
}

const hasOpenOrder = () =>
  new ApiError(409, "This listing has an order in progress and cannot be changed", "LISTING_HAS_OPEN_ORDER");

/** Add this to the filter of an edit or delete: a buyer may reserve the item right after assertNoOpenOrders. */
export const NOT_RESERVED: Document = { reservation: null };

/** Returns whether the listing has any orders. Throws while one of them is still open. */
export async function assertNoOpenOrders(listingId: ObjectId) {
  await expireStaleOrders({ listingId });
  const statuses: string[] = await (await getDb()).collection(COLLECTIONS.orders).distinct("status", { listingId });
  if (OPEN_ORDER_STATUSES.some((status) => statuses.includes(status))) {
    throw hasOpenOrder();
  }
  return statuses.length > 0;
}

/** Hides a listing that has past orders, so order history keeps working. Without orders it is removed for good. */
export async function removeListing(id: ObjectId) {
  const hasOrders = await assertNoOpenOrders(id);
  const listings = (await getDb()).collection(COLLECTIONS.listings);
  const filter = { _id: id, ...NOT_RESERVED };
  const removed = hasOrders
    ? (await listings.updateOne(filter, { $set: { isDeleted: true, isFeatured: false, updatedAt: new Date() } })).matchedCount
    : (await listings.deleteOne(filter)).deletedCount;
  if (removed === 0) throw hasOpenOrder();
}
