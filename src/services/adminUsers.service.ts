import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, type SellerStatus } from "../utils/constants.js";
import { escapeRegex, pageMeta } from "../utils/query.js";
import { withId } from "../utils/serialize.js";
import { notify } from "./notification.service.js";

const projection = {
  name: 1,
  email: 1,
  image: 1,
  role: 1,
  sellerStatus: 1,
  isBanned: 1,
  phone: 1,
  address: 1,
  businessName: 1,
  businessDescription: 1,
  createdAt: 1,
};

async function usersCollection() {
  return (await getDb()).collection(COLLECTIONS.users);
}

export async function listAccounts(options: {
  role: "user" | "seller";
  status?: SellerStatus;
  q?: string;
  page: number;
  limit: number;
  skip: number;
}) {
  const filter: Document = { role: options.role };
  if (options.status) filter.sellerStatus = options.status;
  if (options.q) {
    const pattern = new RegExp(escapeRegex(options.q), "i");
    filter.$or = [{ name: pattern }, { email: pattern }, { businessName: pattern }];
  }

  const users = await usersCollection();
  const [items, total] = await Promise.all([
    users.find(filter, { projection }).sort({ createdAt: -1 }).skip(options.skip).limit(options.limit).toArray(),
    users.countDocuments(filter),
  ]);
  return { items: items.map(withId), meta: pageMeta(total, options.page, options.limit) };
}

export async function getUserDetails(id: ObjectId) {
  const user = await (await usersCollection()).findOne({ _id: id }, { projection });
  if (!user) throw new ApiError(404, "User not found", "NOT_FOUND");
  // As buyer or as seller, newest first.
  const recentOrders = await (await getDb())
    .collection(COLLECTIONS.orders)
    .find(
      { $or: [{ buyerId: id }, { sellerId: id }] },
      { projection: { listingSnapshot: 1, amount: 1, status: 1, paymentStatus: 1, buyerId: 1, createdAt: 1 } },
    )
    .sort({ createdAt: -1 })
    .limit(5)
    .toArray();
  return {
    ...withId(user),
    recentOrders: recentOrders.map(({ buyerId, ...order }) => ({
      ...withId(order as typeof user),
      as: id.equals(buyerId) ? "buyer" : "seller",
    })),
  };
}

export async function setBanned(admin: AuthUser, id: ObjectId, banned: boolean) {
  if (id.equals(admin.objectId)) throw new ApiError(400, "You cannot ban yourself", "INVALID_ACTION");
  const db = await getDb();
  const users = db.collection(COLLECTIONS.users);
  const target = await users.findOne({ _id: id }, { projection: { role: 1 } });
  if (!target) throw new ApiError(404, "User not found", "NOT_FOUND");
  if (target.role === "admin") throw new ApiError(403, "Admin accounts cannot be banned", "FORBIDDEN");

  await users.updateOne({ _id: id }, { $set: { isBanned: banned, updatedAt: new Date() } });

  if (banned) {
    // Better Auth keeps sessions in the "session" collection. Deleting them signs the user out everywhere.
    await db.collection("session").deleteMany({ userId: { $in: [id, id.toString()] } });
  }
  return { id: id.toString(), isBanned: banned };
}

export async function promoteToSeller(admin: AuthUser, id: ObjectId) {
  const users = await usersCollection();
  const target = await users.findOne({ _id: id });
  if (!target) throw new ApiError(404, "User not found", "NOT_FOUND");
  if (target.role !== "user") {
    throw new ApiError(409, "Only buyer accounts can be promoted to seller", "INVALID_ACTION");
  }

  const now = new Date();
  await users.updateOne(
    { _id: id },
    {
      $set: {
        role: "seller",
        sellerStatus: "approved",
        businessName: target.businessName || `${target.name}'s Store`,
        updatedAt: now,
      },
    },
  );
  // Close any open application so it does not stay pending forever.
  await (await getDb())
    .collection(COLLECTIONS.sellerApplications)
    .updateMany(
      { userId: id, status: "pending" },
      { $set: { status: "approved", reviewedBy: admin.objectId, reviewedAt: now } },
    );

  await notify(id, {
    type: "seller_application",
    title: "You are now a seller",
    message: "An administrator promoted your account to seller. You can now create listings.",
    link: "/dashboard/seller",
  });
  return { id: id.toString(), role: "seller", sellerStatus: "approved" };
}