import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../utils/constants.js";
import { withId } from "../utils/serialize.js";

export type NotificationInput = {
  type: "seller_application" | "listing" | "order" | "payment" | "review" | "system";
  title: string;
  message: string;
  link?: string;
};

/** Never throws: a failed notification must not break the action that triggered it. */
export async function notify(userId: ObjectId, input: NotificationInput) {
  try {
    await (await getDb()).collection(COLLECTIONS.notifications).insertOne({
      userId,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link ?? null,
      isRead: false,
      createdAt: new Date(),
    });
  } catch (error) {
    console.error("Failed to create notification:", error);
  }
}

/** Sends the same notification to every user who matches the filter. Never throws either. */
export async function notifyUsers(filter: Document, input: NotificationInput) {
  try {
    const db = await getDb();
    const users = await db.collection(COLLECTIONS.users).find(filter, { projection: { _id: 1 } }).toArray();
    if (users.length === 0) return;
    const now = new Date();
    await db.collection(COLLECTIONS.notifications).insertMany(
      users.map((user) => ({
        userId: user._id,
        type: input.type,
        title: input.title,
        message: input.message,
        link: input.link ?? null,
        isRead: false,
        createdAt: now,
      })),
    );
  } catch (error) {
    console.error("Failed to notify users:", error);
  }
}

export const notifyAdmins = (input: NotificationInput) => notifyUsers({ role: "admin" }, input);

export async function listNotifications(userId: ObjectId) {
  const collection = (await getDb()).collection(COLLECTIONS.notifications);
  const [items, unreadCount] = await Promise.all([
    collection.find({ userId }).sort({ createdAt: -1 }).limit(20).toArray(),
    collection.countDocuments({ userId, isRead: false }),
  ]);
  return { items: items.map(withId), unreadCount };
}

export async function markRead(userId: ObjectId, id: ObjectId) {
  await (await getDb()).collection(COLLECTIONS.notifications).updateOne({ _id: id, userId }, { $set: { isRead: true } });
}

export async function markAllRead(userId: ObjectId) {
  await (await getDb())
    .collection(COLLECTIONS.notifications)
    .updateMany({ userId, isRead: false }, { $set: { isRead: true } });
}