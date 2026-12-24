import { env } from "../config/env.js";
import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../utils/constants.js";

const PASSWORD = "Test1234"; // demo password for all seeded accounts (shown in the README)

const accounts = [
  { name: "Bechedaw Admin", email: "admin@bechedaw.com", signUpRole: "user", role: "admin" },
  { name: "Demo Buyer", email: "buyer@bechedaw.com", signUpRole: "user", role: "user" },
  { name: "Demo Seller", email: "seller@bechedaw.com", signUpRole: "seller", role: "seller", sellerStatus: "approved", businessName: "Demo Second-Hand Store", businessDescription: "Quality pre-owned goods." },
  { name: "Pending Seller", email: "pending@bechedaw.com", signUpRole: "seller", role: "seller", sellerStatus: "pending", businessName: "Pending Seller Shop", businessDescription: "Awaiting approval." },
] as const;

async function signUp(account: (typeof accounts)[number], retry = true): Promise<void> {
  const response = await fetch(`${env.CLIENT_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: env.CLIENT_URL },
    body: JSON.stringify({ name: account.name, email: account.email, password: PASSWORD, role: account.signUpRole }),
  });
  // A production build of the website accepts three sign-ups in ten seconds.
  if (response.status === 429 && retry) {
    await new Promise((resolve) => setTimeout(resolve, 11_000));
    return signUp(account, false);
  }
  if (!response.ok) console.log(`sign-up ${account.email}: ${response.status} (probably exists already)`);
}

/** Gives the pending seller an application, so an admin has something to approve or reject. */
async function addApplication(account: (typeof accounts)[number]) {
  if (!("sellerStatus" in account) || account.sellerStatus !== "pending") return;
  const db = await getDb();
  const user = await db.collection(COLLECTIONS.users).findOne({ email: account.email }, { projection: { _id: 1 } });
  if (!user) return;
  await db.collection(COLLECTIONS.sellerApplications).updateOne(
    { userId: user._id, status: "pending" },
    {
      $setOnInsert: {
        businessName: account.businessName,
        businessDescription: account.businessDescription,
        nidOrDocument: "/sample-document.svg", // a picture on the website, clearly marked as demo data
        reviewedBy: null,
        reviewedAt: null,
        rejectionReason: null,
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );
}

async function main() {
  const users = (await getDb()).collection(COLLECTIONS.users);
  for (const account of accounts) {
    await signUp(account);
    const { signUpRole: _signUpRole, ...fields } = account;
    const result = await users.updateOne({ email: account.email }, { $set: { ...fields, isBanned: false, updatedAt: new Date() } });
    await addApplication(account);
    console.log(`${account.email}: ${result.matchedCount ? "ready" : "NOT FOUND"}`);
  }
  console.log("Done.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});