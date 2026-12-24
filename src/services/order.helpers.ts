import type { ClientSession, Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { COLLECTIONS, type OrderStatus } from "../utils/constants.js";
import { notify, type NotificationInput } from "./notification.service.js";

export type Viewer = "buyer" | "seller" | "admin";

export async function orderCollections() {
  const db = await getDb();
  return {
    orders: db.collection(COLLECTIONS.orders),
    payments: db.collection(COLLECTIONS.payments),
    listings: db.collection(COLLECTIONS.listings),
  };
}

/** Runs several writes as one: either all of them are saved or none. Pass `session` to every call inside. */
export async function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.client.withSession((session) => session.withTransaction(() => work(session)));
}

export const timelineEntry = (status: OrderStatus, by: Viewer | "system") => ({ status, at: new Date(), by });

/** While a refund request is waiting (or being paid out), the order cannot move on. */
export const UNDER_REVIEW = ["pending", "approved"];
export const NOT_UNDER_REVIEW: Document = { "refundRequest.status": { $nin: UNDER_REVIEW } };

/** An order counts as a sale once it was paid. */
export const WAS_PAID: Document = { paymentStatus: { $ne: "unpaid" } };

/** What this person may do with the order right now. The buttons on the client come from this list. */
export function orderActions(order: Document, viewer: Viewer): string[] {
  const underReview = UNDER_REVIEW.includes(order.refundRequest?.status);
  const paidAndOpen = order.status === "confirmed" || order.status === "shipped";

  if (viewer === "admin") return paidAndOpen && underReview ? ["approveRefund", "rejectRefund"] : [];
  if (viewer === "buyer" && order.status === "pending") return ["pay", "cancel"];
  if (underReview) return [];
  if (viewer === "seller") return order.status === "confirmed" ? ["ship"] : order.status === "shipped" ? ["deliver"] : [];
  // `review` is there once the buyer wrote one, also when an admin removed it later.
  if (order.status === "delivered") return order.review ? [] : ["review"];
  return [
    ...(order.status === "shipped" ? ["deliver"] : []),
    ...(paidAndOpen && !order.refundRequest ? ["requestRefund"] : []),
  ];
}

export const orderNumber = (id: ObjectId) => `#${id.toString().slice(-8).toUpperCase()}`;

/** Notifies one side of an order and links to the order page of their own dashboard. */
export async function notifyAboutOrder(userId: ObjectId, orderId: ObjectId, input: Omit<NotificationInput, "link">) {
  const user = await (await getDb()).collection(COLLECTIONS.users).findOne({ _id: userId }, { projection: { role: 1 } });
  await notify(userId, { ...input, link: `/dashboard/${user?.role === "seller" ? "seller" : "user"}/orders/${orderId}` });
}
