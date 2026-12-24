import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, type ListingStatus } from "../utils/constants.js";
import { containsText, pageMeta } from "../utils/query.js";
import { removeListing, toManagedListing, withCategory } from "./listing.helpers.js";
import { notify } from "./notification.service.js";
import { notifyPriceDrop } from "./wishlist.service.js";

const SELLER_LISTINGS_PAGE = "/dashboard/seller/listings";

const SORTS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  "price-asc": { price: 1, _id: -1 },
  "price-desc": { price: -1, _id: 1 },
};

const listingsCollection = async () => (await getDb()).collection(COLLECTIONS.listings);

export async function listAllListings(options: {
  status?: ListingStatus;
  sellerId?: ObjectId;
  q?: string;
  sort?: string;
  page: number;
  limit: number;
  skip: number;
}) {
  const filter: Document = { isDeleted: false };
  if (options.status) filter.status = options.status;
  if (options.sellerId) filter.sellerId = options.sellerId;
  if (options.q) filter.title = containsText(options.q);

  const listings = await listingsCollection();
  const [items, total] = await Promise.all([
    listings
      .aggregate([
        { $match: filter },
        { $sort: SORTS[options.sort ?? "newest"] ?? SORTS.newest },
        { $skip: options.skip },
        { $limit: options.limit },
        ...withCategory,
        {
          $lookup: {
            from: COLLECTIONS.users,
            localField: "sellerId",
            foreignField: "_id",
            pipeline: [{ $project: { _id: 0, id: "$_id", name: 1, email: 1, businessName: 1, isBanned: 1 } }],
            as: "seller",
          },
        },
        { $set: { seller: { $first: "$seller" } } },
      ])
      .toArray(),
    listings.countDocuments(filter),
  ]);
  return { items: items.map(toManagedListing), meta: pageMeta(total, options.page, options.limit) };
}

export async function reviewListing(id: ObjectId, decision: "approved" | "rejected", reason?: string) {
  const listings = await listingsCollection();
  // Atomic: only a pending listing can be reviewed, and only once.
  const listing = await listings.findOneAndUpdate(
    { _id: id, isDeleted: false, status: "pending" },
    { $set: { status: decision, rejectionReason: reason ?? null, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!listing) {
    throw (await listings.findOne({ _id: id, isDeleted: false }, { projection: { _id: 1 } }))
      ? new ApiError(409, "This listing was already reviewed", "ALREADY_REVIEWED")
      : new ApiError(404, "Listing not found", "NOT_FOUND");
  }

  await notify(listing.sellerId, {
    type: "listing",
    title: decision === "approved" ? "Listing approved" : "Listing rejected",
    message:
      decision === "approved"
        ? `"${listing.title}" is now live on the marketplace.`
        : `"${listing.title}" was rejected. Reason: ${reason}`,
    link: SELLER_LISTINGS_PAGE,
  });
  if (decision === "approved" && listing.lastPublicPrice > listing.price) await notifyPriceDrop(listing);
  return toManagedListing(listing);
}

export async function setFeatured(id: ObjectId, isFeatured: boolean) {
  const listings = await listingsCollection();
  const listing = await listings.findOneAndUpdate(
    { _id: id, isDeleted: false, ...(isFeatured ? { status: "approved" } : {}) },
    { $set: { isFeatured, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!listing) {
    throw (await listings.findOne({ _id: id, isDeleted: false }, { projection: { _id: 1 } }))
      ? new ApiError(409, "Only approved listings can be featured", "NOT_APPROVED")
      : new ApiError(404, "Listing not found", "NOT_FOUND");
  }
  return toManagedListing(listing);
}

export async function removeListingAsAdmin(id: ObjectId) {
  const listing = await (await listingsCollection()).findOne({ _id: id, isDeleted: false });
  if (!listing) throw new ApiError(404, "Listing not found", "NOT_FOUND");
  await removeListing(id);
  await notify(listing.sellerId, {
    type: "listing",
    title: "Listing removed",
    message: `"${listing.title}" was removed by an administrator.`,
    link: SELLER_LISTINGS_PAGE,
  });
  return { id: id.toString() };
}
