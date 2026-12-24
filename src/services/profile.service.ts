import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS } from "../utils/constants.js";
import type { UpdateProfileInput } from "../validators/profile.validators.js";

export async function getProfile(user: AuthUser) {
  const doc = await (await getDb()).collection(COLLECTIONS.users).findOne({ _id: user.objectId });
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    sellerStatus: user.sellerStatus,
    image: doc?.image ?? null,
    phone: doc?.phone ?? null,
    address: doc?.address ?? null,
    businessName: doc?.businessName ?? null,
    businessDescription: doc?.businessDescription ?? null,
    createdAt: doc?.createdAt ?? null,
  };
}

/** Changes only the signed-in user's own details. Better Auth reads the same document, so the menu shows them too. */
export async function updateProfile(user: AuthUser, changes: UpdateProfileInput) {
  if (changes.businessName !== undefined || changes.businessDescription !== undefined) {
    if (user.role !== "seller") throw new ApiError(403, "Only sellers have business details", "FORBIDDEN");
    // Until then the admin is still checking the business details of the application.
    if (user.sellerStatus !== "approved") {
      throw new ApiError(403, "You can change business details once your seller account is approved", "SELLER_NOT_APPROVED");
    }
  }
  const fields = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  await (await getDb())
    .collection(COLLECTIONS.users)
    .updateOne({ _id: user.objectId }, { $set: { ...fields, updatedAt: new Date() } });
  return getProfile({ ...user, name: changes.name ?? user.name });
}
