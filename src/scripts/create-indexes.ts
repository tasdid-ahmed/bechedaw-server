import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../utils/constants.js";

async function main() {
  const db = await getDb();
  await db.collection(COLLECTIONS.categories).createIndex({ slug: 1 }, { unique: true, name: "categories_slug_uidx" });
  await db
    .collection(COLLECTIONS.notifications)
    .createIndex({ userId: 1, createdAt: -1 }, { name: "notifications_user_created_idx" });
  const applications = db.collection(COLLECTIONS.sellerApplications);
  await applications.createIndex({ userId: 1, createdAt: -1 }, { name: "sellerApplications_user_created_idx" });
  // At most one pending application per user, enforced by the database.
  await applications.createIndex(
    { userId: 1 },
    { unique: true, partialFilterExpression: { status: "pending" }, name: "sellerApplications_one_pending_uidx" },
  );

  const listings = db.collection(COLLECTIONS.listings);
  // The first two fields match the public filter, the rest match each sort order.
  await listings.createIndex({ status: 1, isDeleted: 1, createdAt: -1, _id: -1 }, { name: "listings_public_newest_idx" });
  await listings.createIndex({ status: 1, isDeleted: 1, price: 1, _id: -1 }, { name: "listings_public_price_idx" });
  await listings.createIndex({ status: 1, isDeleted: 1, views: -1, _id: -1 }, { name: "listings_public_views_idx" });
  await listings.createIndex({ categoryId: 1, status: 1, createdAt: -1 }, { name: "listings_category_idx" });
  await listings.createIndex({ sellerId: 1, createdAt: -1 }, { name: "listings_seller_created_idx" });

  const orders = db.collection(COLLECTIONS.orders);
  // Checked before every listing edit and delete.
  await orders.createIndex({ listingId: 1, status: 1 }, { name: "orders_listing_status_idx" });
  await orders.createIndex({ buyerId: 1, createdAt: -1 }, { name: "orders_buyer_created_idx" });
  await orders.createIndex({ sellerId: 1, createdAt: -1 }, { name: "orders_seller_created_idx" });
  await orders.createIndex({ status: 1, reservedUntil: 1 }, { name: "orders_status_reserved_idx" });

  const payments = db.collection(COLLECTIONS.payments);
  await payments.createIndex({ transactionId: 1 }, { unique: true, name: "payments_transaction_uidx" });
  await payments.createIndex({ stripeSessionId: 1 }, { unique: true, name: "payments_session_uidx" });
  // At most one successful payment per order, enforced by the database.
  await payments.createIndex(
    { orderId: 1 },
    { unique: true, partialFilterExpression: { status: "paid" }, name: "payments_one_paid_per_order_uidx" },
  );
  await payments.createIndex({ buyerId: 1, createdAt: -1 }, { name: "payments_buyer_created_idx" });
  await payments.createIndex({ sellerId: 1, createdAt: -1 }, { name: "payments_seller_created_idx" });

  const reviews = db.collection(COLLECTIONS.reviews);
  // At most one review per order, enforced by the database.
  await reviews.createIndex({ orderId: 1 }, { unique: true, name: "reviews_order_uidx" });
  await reviews.createIndex({ sellerId: 1, createdAt: -1 }, { name: "reviews_seller_created_idx" });
  await reviews.createIndex({ reviewerId: 1, createdAt: -1 }, { name: "reviews_reviewer_created_idx" });
  const users = db.collection(COLLECTIONS.users);
  // Better Auth checks this too, but two sign-ups at the same moment could both pass its check.
  await users.createIndex({ email: 1 }, { unique: true, name: "users_email_uidx" });
  // Finds everyone who saved a listing, for price drop notifications.
  await users.createIndex({ wishlist: 1 }, { name: "users_wishlist_idx" });
  console.log("Indexes ready");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
