import { ObjectId, type Document } from "mongodb";
import { getDb } from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, LISTING_CONDITIONS } from "../utils/constants.js";
import { parsePagination } from "../utils/pagination.js";
import { containsText, pageMeta, queryText } from "../utils/query.js";
import { withId } from "../utils/serialize.js";
import { publicListingFilter, withCategory } from "./listing.helpers.js";
import { sellerRating } from "./review.service.js";

const PAGE_SIZE = 12;

// _id breaks ties, so an item never appears on two pages.
const SORTS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1, _id: -1 },
  "price-asc": { price: 1, _id: -1 },
  "price-desc": { price: -1, _id: 1 },
  popular: { views: -1, _id: -1 },
};

/** Only what a listing card shows. Seller contact details are never sent to the public. */
export const cardStages = [
  ...withCategory,
  {
    $project: {
      title: 1,
      shortDescription: { $substrCP: ["$description", 0, 140] },
      image: { $first: "$images" },
      price: 1,
      condition: 1,
      location: 1,
      status: 1,
      isFeatured: 1,
      views: 1,
      createdAt: 1,
      category: 1,
      isReserved: { $gt: ["$reservation.until", "$$NOW"] },
    },
  },
];

const priceOf = (value: unknown) => {
  const price = typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(price) && price >= 0 ? price : undefined;
};

/** Accepts a category slug or id. Returns null when there is no such active category. */
async function findCategoryId(value: string): Promise<ObjectId | null> {
  const key = /^[a-f\d]{24}$/i.test(value) ? { _id: new ObjectId(value) } : { slug: value };
  const category = await (await getDb())
    .collection(COLLECTIONS.categories)
    .findOne({ ...key, isActive: true }, { projection: { _id: 1 } });
  return category?._id ?? null;
}

/** Search, filters, sorting and paging all run in MongoDB. Unknown or malformed filters are ignored. */
export async function searchListings(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, PAGE_SIZE);
  const filter: Document = await publicListingFilter();

  const q = queryText(query.q);
  // Every word must be there, in any order: "wooden table" also finds "Wooden Study Table".
  if (q) filter.$and = q.split(/\s+/).map((word) => ({ $or: [{ title: containsText(word) }, { description: containsText(word) }] }));

  const category = queryText(query.category);
  if (category) {
    const categoryId = await findCategoryId(category);
    if (!categoryId) return { items: [], meta: pageMeta(0, page, limit) };
    filter.categoryId = categoryId;
  }

  const minPrice = priceOf(query.minPrice);
  const maxPrice = priceOf(query.maxPrice);
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {
      ...(minPrice !== undefined ? { $gte: minPrice } : {}),
      ...(maxPrice !== undefined ? { $lte: maxPrice } : {}),
    };
  }

  // One condition or several, e.g. ?condition=used,like-new
  const wanted = (queryText(query.condition) ?? "").split(",");
  const conditions = LISTING_CONDITIONS.filter((condition) => wanted.includes(condition));
  if (conditions.length > 0) filter.condition = { $in: conditions };

  const location = queryText(query.location);
  if (location) filter.location = containsText(location);

  const sort = SORTS[queryText(query.sort) ?? "newest"] ?? SORTS.newest;
  const listings = (await getDb()).collection(COLLECTIONS.listings);
  const [items, total] = await Promise.all([
    listings.aggregate([{ $match: filter }, { $sort: sort }, { $skip: skip }, { $limit: limit }, ...cardStages]).toArray(),
    listings.countDocuments(filter),
  ]);
  return { items: items.map(withId), meta: pageMeta(total, page, limit) };
}

export async function listFeatured(limit = 8) {
  const items = await (await getDb())
    .collection(COLLECTIONS.listings)
    .aggregate([
      { $match: { ...(await publicListingFilter()), isFeatured: true } },
      { $sort: SORTS.newest },
      { $limit: limit },
      ...cardStages,
    ])
    .toArray();
  return items.map(withId);
}

/** Cards for these listings, in the same order. Those that are no longer for sale are left out. */
export async function listingCards(ids: string[]) {
  const items = await (await getDb())
    .collection(COLLECTIONS.listings)
    .aggregate([{ $match: { ...(await publicListingFilter()), _id: { $in: ids.map((id) => new ObjectId(id)) } } }, ...cardStages])
    .toArray();
  return items.map(withId).sort((a, b) => ids.indexOf(String(a.id)) - ids.indexOf(String(b.id)));
}

/** Returns the listing and adds one view, unless `countView` is false (e.g. on the checkout page). Sold items stay readable, so old links and orders still work. */
export async function viewListing(id: ObjectId, countView = true) {
  const db = await getDb();
  const listing = await db
    .collection(COLLECTIONS.listings)
    .findOneAndUpdate(
      { ...(await publicListingFilter()), status: { $in: ["approved", "sold"] }, _id: id },
      { $inc: { views: countView ? 1 : 0 } },
      { returnDocument: "after", projection: { isDeleted: 0, rejectionReason: 0, lastPublicPrice: 0 } },
    );
  if (!listing) throw new ApiError(404, "Listing not found", "NOT_FOUND");
  // Which order holds the item is nobody else's business. Visitors only see that it is reserved.
  const { reservation, ...visible } = listing;

  const [category, seller, rating] = await Promise.all([
    db.collection(COLLECTIONS.categories).findOne({ _id: listing.categoryId }, { projection: { name: 1, slug: 1, isActive: 1 } }),
    db
      .collection(COLLECTIONS.users)
      .findOne({ _id: listing.sellerId }, { projection: { name: 1, businessName: 1, image: 1, createdAt: 1 } }),
    sellerRating(listing.sellerId),
  ]);
  return {
    ...withId(visible as typeof listing),
    isReserved: Boolean(reservation && reservation.until > new Date()),
    category: category && withId(category),
    seller: seller && {
      id: seller._id,
      name: seller.businessName || seller.name,
      image: seller.image ?? null,
      memberSince: seller.createdAt ?? null,
      rating,
    },
  };
}
