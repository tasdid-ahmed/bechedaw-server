import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, OPEN_ORDER_STATUSES } from "../utils/constants.js";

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

/** Returns whether the listing has any orders. Throws while one of them is still open. */
export async function assertNoOpenOrders(listingId: ObjectId) {
  const statuses: string[] = await (await getDb()).collection(COLLECTIONS.orders).distinct("status", { listingId });
  if (OPEN_ORDER_STATUSES.some((status) => statuses.includes(status))) {
    throw new ApiError(409, "This listing has an order in progress and cannot be changed", "LISTING_HAS_OPEN_ORDER");
  }
  return statuses.length > 0;
}

/** Hides a listing that has past orders, so order history keeps working. Without orders it is removed for good. */
export async function removeListing(id: ObjectId) {
  const hasOrders = await assertNoOpenOrders(id);
  const listings = (await getDb()).collection(COLLECTIONS.listings);
  if (hasOrders) {
    await listings.updateOne({ _id: id }, { $set: { isDeleted: true, isFeatured: false, updatedAt: new Date() } });
  } else {
    await listings.deleteOne({ _id: id });
  }
}
