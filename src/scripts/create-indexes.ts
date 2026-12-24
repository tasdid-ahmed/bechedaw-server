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
  // Checked before every listing edit and delete.
  await db.collection(COLLECTIONS.orders).createIndex({ listingId: 1, status: 1 }, { name: "orders_listing_status_idx" });
  console.log("Indexes ready");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
