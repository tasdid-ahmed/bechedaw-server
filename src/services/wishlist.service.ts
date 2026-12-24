import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS } from "../utils/constants.js";
import { pageMeta } from "../utils/query.js";
import { withId } from "../utils/serialize.js";
import { publicListingFilter } from "./listing.helpers.js";
import { notifyUsers } from "./notification.service.js";
import { cardStages } from "./publicListing.service.js";

// The saved listing ids live in the user's own document, oldest first.
const usersCollection = async () => (await getDb()).collection(COLLECTIONS.users);

export async function savedIds(user: AuthUser): Promise<ObjectId[]> {
  const doc = await (await usersCollection()).findOne({ _id: user.objectId }, { projection: { wishlist: 1 } });
  return doc?.wishlist ?? [];
}

/** Matches the saved items that are still on the marketplace, sold ones included. */
export async function savedListingsFilter(user: AuthUser, ids?: ObjectId[]): Promise<Document> {
  return { ...(await publicListingFilter()), status: { $in: ["approved", "sold"] }, _id: { $in: ids ?? (await savedIds(user)) } };
}

/** Saved items as listing cards, the latest saved first. */
export async function listWishlist(user: AuthUser, { page, limit, skip }: { page: number; limit: number; skip: number }) {
  const ids = await savedIds(user);
  const match = await savedListingsFilter(user, ids);
  const listings = (await getDb()).collection(COLLECTIONS.listings);
  const [items, total] = await Promise.all([
    listings
      .aggregate([
        { $match: match },
        { $set: { position: { $indexOfArray: [ids, "$_id"] } } },
        { $sort: { position: -1 } },
        { $skip: skip },
        { $limit: limit },
        ...cardStages,
      ])
      .toArray(),
    listings.countDocuments(match),
  ]);
  return { items: items.map(withId), meta: pageMeta(total, page, limit) };
}

export async function addToWishlist(user: AuthUser, listingId: ObjectId) {
  const listing = await (await getDb())
    .collection(COLLECTIONS.listings)
    .findOne({ ...(await publicListingFilter()), _id: listingId }, { projection: { sellerId: 1 } });
  if (!listing) throw new ApiError(404, "This listing is no longer available", "NOT_FOUND");
  if (user.objectId.equals(listing.sellerId)) throw new ApiError(409, "This is your own listing", "OWN_LISTING");
  await (await usersCollection()).updateOne({ _id: user.objectId }, { $addToSet: { wishlist: listingId } });
}

export async function removeFromWishlist(user: AuthUser, listingId: ObjectId) {
  await (await usersCollection()).updateOne({ _id: user.objectId }, { $pull: { wishlist: listingId } } as Document);
}

const bdt = (amount: number) => `BDT ${amount.toLocaleString("en-US")}`;

/** Tells everyone who saved the item that it is cheaper than when they last saw it on the marketplace. */
export async function notifyPriceDrop(listing: Document) {
  await notifyUsers(
    { wishlist: listing._id },
    {
      type: "listing",
      title: "Price drop on an item you saved",
      message: `"${listing.title}" now costs ${bdt(listing.price)}. It was ${bdt(listing.lastPublicPrice)}.`,
      link: `/listings/${listing._id}`,
    },
  );
}
