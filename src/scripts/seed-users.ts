import { env } from "../config/env.js";
import { getDb } from "../config/db.js";
import { USERS_COLLECTION } from "../utils/constants.js";

const PASSWORD = "Test1234"; // demo password for all seeded accounts (shown in the README)

const accounts = [
  { name: "Bechedaw Admin", email: "admin@bechedaw.com", signUpRole: "user", role: "admin" },
  { name: "Demo Buyer", email: "buyer@bechedaw.com", signUpRole: "user", role: "user" },
  { name: "Demo Seller", email: "seller@bechedaw.com", signUpRole: "seller", role: "seller", sellerStatus: "approved", businessName: "Demo Second-Hand Store", businessDescription: "Quality pre-owned goods." },
  { name: "Pending Seller", email: "pending@bechedaw.com", signUpRole: "seller", role: "seller", sellerStatus: "pending", businessName: "Pending Seller Shop", businessDescription: "Awaiting approval." },
] as const;

async function signUp(account: (typeof accounts)[number]) {
  const response = await fetch(`${env.CLIENT_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: env.CLIENT_URL },
    body: JSON.stringify({ name: account.name, email: account.email, password: PASSWORD, role: account.signUpRole }),
  });
  if (!response.ok) console.log(`sign-up ${account.email}: ${response.status} (probably exists already)`);
}

async function main() {
  const users = (await getDb()).collection(USERS_COLLECTION);
  for (const account of accounts) {
    await signUp(account);
    const { signUpRole: _signUpRole, ...fields } = account;
    const result = await users.updateOne({ email: account.email }, { $set: { ...fields, isBanned: false, updatedAt: new Date() } });
    console.log(`${account.email}: ${result.matchedCount ? "ready" : "NOT FOUND"}`);
  }
  console.log("Done.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});