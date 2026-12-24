import type { Collection, Document } from "mongodb";
import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { COLLECTIONS } from "../utils/constants.js";
import { UNDER_REVIEW, WAS_PAID } from "./order.helpers.js";
import { savedListingsFilter } from "./wishlist.service.js";

/*
 * Every number on the dashboards comes from an aggregation pipeline in this file.
 * - Revenue and spending count paid orders. A refund takes the order off again.
 * - Months are Bangladesh months, like the date filters of the order lists.
 */
const UTC_OFFSET = "+06:00";
const MONTHS = 6;

/** The last six months as "2026-12", oldest first, and the moment the first one began. */
function lastMonths() {
  const here = new Date(Date.now() + 6 * 60 * 60 * 1000);
  const months = Array.from({ length: MONTHS }, (_, index) =>
    new Date(Date.UTC(here.getUTCFullYear(), here.getUTCMonth() - MONTHS + 1 + index, 1)).toISOString().slice(0, 7),
  );
  return { months, since: new Date(`${months[0]}-01T00:00:00${UTC_OFFSET}`) };
}

const countIf = (condition: Document) => ({ $sum: { $cond: [condition, 1, 0] } });
const is = (field: string, value: string) => ({ $eq: [field, value] });
const paidAmount = { $sum: { $cond: [is("$paymentStatus", "paid"), "$amount", 0] } };

/** One row of totals over everything that matches, or the zeros when nothing does. */
async function totals<T extends Document>(collection: Collection, match: Document, fields: Document, zeros: T): Promise<T> {
  const [row] = await collection
    .aggregate<T>([{ $match: match }, { $group: { _id: null, ...fields } }, { $project: { _id: 0 } }])
    .toArray();
  return row ?? zeros;
}

/** Totals for each of the last six months. Months without any data get the zeros. */
async function monthly<T extends Document>(
  collection: Collection,
  match: Document,
  dateField: string,
  fields: Document,
  zeros: T,
): Promise<({ month: string } & T)[]> {
  const { months, since } = lastMonths();
  const rows = await collection
    .aggregate([
      { $match: { ...match, [dateField]: { $gte: since } } },
      { $group: { _id: { $dateToString: { date: `$${dateField}`, format: "%Y-%m", timezone: UTC_OFFSET } }, ...fields } },
    ])
    .toArray();
  return months.map((month) => {
    const { _id, ...found } = rows.find((row) => row._id === month) ?? {};
    return { month, ...zeros, ...found };
  });
}

const listingTotals = (listings: Collection, match: Document) =>
  totals(
    listings,
    { ...match, isDeleted: false },
    {
      total: { $sum: 1 },
      approved: countIf(is("$status", "approved")),
      pending: countIf(is("$status", "pending")),
      sold: countIf(is("$status", "sold")),
      rejected: countIf(is("$status", "rejected")),
    },
    { total: 0, approved: 0, pending: 0, sold: 0, rejected: 0 },
  );

async function collections() {
  const db = await getDb();
  return {
    users: db.collection(COLLECTIONS.users),
    listings: db.collection(COLLECTIONS.listings),
    orders: db.collection(COLLECTIONS.orders),
    reviews: db.collection(COLLECTIONS.reviews),
    applications: db.collection(COLLECTIONS.sellerApplications),
  };
}

const count = { count: { $sum: 1 } };

export async function buyerAnalytics(user: AuthUser) {
  const { orders, listings, reviews } = await collections();
  const mine = { buyerId: user.objectId };
  const [order, wishlist, review, months] = await Promise.all([
    totals(orders, mine, { ...count, spent: paidAmount }, { count: 0, spent: 0 }),
    totals(listings, await savedListingsFilter(user), count, { count: 0 }),
    totals(reviews, { reviewerId: user.objectId }, count, { count: 0 }),
    monthly(orders, { ...mine, paymentStatus: "paid" }, "paidAt", { orders: { $sum: 1 }, spent: paidAmount }, { orders: 0, spent: 0 }),
  ]);
  return { orders: order.count, spent: order.spent, wishlist: wishlist.count, reviews: review.count, monthly: months };
}

export async function sellerAnalytics(seller: AuthUser) {
  const { orders, listings } = await collections();
  const mine = { sellerId: seller.objectId };
  const canShip = { $and: [is("$status", "confirmed"), { $not: [{ $in: ["$refundRequest.status", UNDER_REVIEW] }] }] };
  const [listing, sales, months] = await Promise.all([
    listingTotals(listings, mine),
    totals(
      orders,
      { ...mine, ...WAS_PAID },
      { orders: { $sum: 1 }, revenue: paidAmount, pendingShipments: countIf(canShip) },
      { orders: 0, revenue: 0, pendingShipments: 0 },
    ),
    monthly(orders, { ...mine, paymentStatus: "paid" }, "paidAt", { orders: { $sum: 1 }, revenue: paidAmount }, { orders: 0, revenue: 0 }),
  ]);
  return { listings: listing, ...sales, monthly: months };
}

const popularCategories = (listings: Collection, limit = 5) =>
  listings
    .aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: "$categoryId", listings: { $sum: 1 } } },
      { $lookup: { from: COLLECTIONS.categories, localField: "_id", foreignField: "_id", as: "category" } },
      { $project: { _id: 0, id: "$_id", name: { $first: "$category.name" }, listings: 1 } },
      { $sort: { listings: -1, name: 1 } },
      { $limit: limit },
    ])
    .toArray();

/** Listings, orders and revenue per seller, best sellers first. */
const topSellers = (users: Collection, limit = 5) =>
  users
    .aggregate([
      { $match: { role: "seller", sellerStatus: "approved" } },
      {
        $lookup: {
          from: COLLECTIONS.listings,
          localField: "_id",
          foreignField: "sellerId",
          pipeline: [{ $match: { isDeleted: false } }, { $group: { _id: null, ...count } }],
          as: "listings",
        },
      },
      {
        $lookup: {
          from: COLLECTIONS.orders,
          localField: "_id",
          foreignField: "sellerId",
          pipeline: [{ $match: WAS_PAID }, { $group: { _id: null, ...count, revenue: paidAmount } }],
          as: "sales",
        },
      },
      {
        $project: {
          _id: 0,
          id: "$_id",
          name: { $cond: [{ $gt: ["$businessName", ""] }, "$businessName", "$name"] },
          listings: { $ifNull: [{ $first: "$listings.count" }, 0] },
          orders: { $ifNull: [{ $first: "$sales.count" }, 0] },
          revenue: { $ifNull: [{ $first: "$sales.revenue" }, 0] },
        },
      },
      { $sort: { revenue: -1, orders: -1, listings: -1, id: 1 } },
      { $limit: limit },
    ])
    .toArray();

export async function adminAnalytics() {
  const { users, orders, listings, applications } = await collections();
  const isSeller = (status: string) => countIf({ $and: [is("$role", "seller"), is("$sellerStatus", status)] });
  const [people, listing, order, waiting, categories, sellers, newListings, newOrders, revenue, decisions] = await Promise.all([
    totals(
      users,
      {},
      { total: { $sum: 1 }, buyers: countIf(is("$role", "user")), approved: isSeller("approved"), pending: isSeller("pending") },
      { total: 0, buyers: 0, approved: 0, pending: 0 },
    ),
    listingTotals(listings, {}),
    totals(orders, {}, { ...count, revenue: paidAmount }, { count: 0, revenue: 0 }),
    totals(applications, { status: "pending" }, count, { count: 0 }),
    popularCategories(listings),
    topSellers(users),
    monthly(listings, { isDeleted: false }, "createdAt", { listings: { $sum: 1 } }, { listings: 0 }),
    monthly(orders, {}, "createdAt", { orders: { $sum: 1 } }, { orders: 0 }),
    monthly(orders, { paymentStatus: "paid" }, "paidAt", { revenue: paidAmount }, { revenue: 0 }),
    monthly(
      applications,
      { status: { $in: ["approved", "rejected"] } },
      "reviewedAt",
      { approved: countIf(is("$status", "approved")), rejected: countIf(is("$status", "rejected")) },
      { approved: 0, rejected: 0 },
    ),
  ]);

  return {
    users: { total: people.total, buyers: people.buyers },
    sellers: { total: people.approved + people.pending, approved: people.approved, pending: people.pending },
    listings: listing,
    orders: order.count,
    revenue: order.revenue,
    pendingApplications: waiting.count,
    // All four lists cover the same months in the same order.
    monthly: newListings.map((row, index) => ({ ...row, ...newOrders[index]!, ...revenue[index]!, ...decisions[index]! })),
    categories,
    topSellers: sellers,
  };
}
