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
  console.log("Indexes ready");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
