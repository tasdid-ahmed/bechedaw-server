import { ObjectId, type Document } from "mongodb";
import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, type ListingStatus } from "../utils/constants.js";
import { containsText, pageMeta } from "../utils/query.js";
import type { CreateListingInput, UpdateListingInput } from "../validators/listing.validators.js";
import { assertNoOpenOrders, NOT_RESERVED, removeListing, toManagedListing, withCategory } from "./listing.helpers.js";

const listingsCollection = async () => (await getDb()).collection(COLLECTIONS.listings);

async function activeCategoryId(id: string) {
  const category = await (await getDb())
    .collection(COLLECTIONS.categories)
    .findOne({ _id: new ObjectId(id), isActive: true }, { projection: { _id: 1 } });
  if (!category) throw new ApiError(400, "Please choose a valid category", "INVALID_CATEGORY");
  return category._id;
}

async function findOwned(seller: AuthUser, id: ObjectId) {
  const listing = await (await listingsCollection()).findOne({ _id: id, isDeleted: false });
  if (!listing) throw new ApiError(404, "Listing not found", "NOT_FOUND");
  if (!seller.objectId.equals(listing.sellerId)) {
    throw new ApiError(403, "You can only manage your own listings", "FORBIDDEN");
  }
  return listing;
}

export async function listMyListings(
  seller: AuthUser,
  options: { status?: ListingStatus; q?: string; page: number; limit: number; skip: number },
) {
  const filter: Document = { sellerId: seller.objectId, isDeleted: false };
  if (options.status) filter.status = options.status;
  if (options.q) filter.title = containsText(options.q);

  const listings = await listingsCollection();
  const [items, total] = await Promise.all([
    listings
      .aggregate([
        { $match: filter },
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: options.skip },
        { $limit: options.limit },
        ...withCategory,
      ])
      .toArray(),
    listings.countDocuments(filter),
  ]);
  return { items: items.map(toManagedListing), meta: pageMeta(total, options.page, options.limit) };
}

export async function getMyListing(seller: AuthUser, id: ObjectId) {
  return toManagedListing(await findOwned(seller, id));
}

export async function createListing(seller: AuthUser, input: CreateListingInput) {
  const now = new Date();
  const doc = {
    ...input,
    categoryId: await activeCategoryId(input.categoryId),
    sellerId: seller.objectId,
    status: "pending" as ListingStatus,
    isFeatured: false,
    views: 0,
    isDeleted: false,
    rejectionReason: null,
    createdAt: now,
    updatedAt: now,
  };
  const { insertedId } = await (await listingsCollection()).insertOne(doc);
  return toManagedListing({ _id: insertedId, ...doc });
}

/** Every edit goes back to "pending", so nothing reaches the public without an admin seeing it. */
export async function updateListing(seller: AuthUser, id: ObjectId, input: UpdateListingInput) {
  const listing = await findOwned(seller, id);
  if (listing.status === "sold") throw new ApiError(409, "Sold listings cannot be edited", "LISTING_SOLD");
  await assertNoOpenOrders(id);

  const { categoryId, ...fields } = input;
  const changes: Document = { ...fields, status: "pending", rejectionReason: null, updatedAt: new Date() };
  if (categoryId) changes.categoryId = await activeCategoryId(categoryId);
  // What the public saw last. After approval, people who saved the item hear about a lower price.
  if (listing.status === "approved") changes.lastPublicPrice = listing.price;

  // Checked again here, in case the listing was reserved or sold in the meantime.
  const updated = await (await listingsCollection()).findOneAndUpdate(
    { _id: id, isDeleted: false, status: { $ne: "sold" }, ...NOT_RESERVED },
    { $set: changes },
    { returnDocument: "after" },
  );
  if (!updated) throw new ApiError(409, "This item was just reserved or sold and cannot be edited", "LISTING_HAS_OPEN_ORDER");
  return toManagedListing(updated);
}

export async function deleteListing(seller: AuthUser, id: ObjectId) {
  await findOwned(seller, id);
  await removeListing(id);
  return { id: id.toString() };
}
