import type { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import type { AuthUser } from "../types/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS, type SellerStatus } from "../utils/constants.js";
import { pageMeta } from "../utils/query.js";
import { withId } from "../utils/serialize.js";
import { notify, notifyAdmins } from "./notification.service.js";

type ApplicationInput = { businessName: string; businessDescription: string; nidOrDocument: string };

async function collections() {
  const db = await getDb();
  return { users: db.collection(COLLECTIONS.users), apps: db.collection(COLLECTIONS.sellerApplications) };
}

/** Used by registered sellers (pending/rejected) and by buyers who want to upgrade. */
export async function submitApplication(user: AuthUser, input: ApplicationInput) {
  if (user.role === "admin") throw new ApiError(403, "Admins cannot apply to become sellers", "FORBIDDEN");
  if (user.role === "seller" && user.sellerStatus === "approved") {
    throw new ApiError(409, "You are already an approved seller", "ALREADY_SELLER");
  }

  const { users, apps } = await collections();
  if (await apps.findOne({ userId: user.objectId, status: "pending" })) {
    throw new ApiError(409, "You already have a pending application", "APPLICATION_PENDING");
  }

  const now = new Date();
  const doc = {
    userId: user.objectId,
    businessName: input.businessName,
    businessDescription: input.businessDescription,
    nidOrDocument: input.nidOrDocument,
    status: "pending" as SellerStatus,
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
    createdAt: now,
  };

  let insertedId: ObjectId;
  try {
    ({ insertedId } = await apps.insertOne(doc));
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ApiError(409, "You already have a pending application", "APPLICATION_PENDING");
    }
    throw error;
  }

  if (user.role === "seller") {
    await users.updateOne(
      { _id: user.objectId },
      {
        $set: {
          sellerStatus: "pending",
          businessName: input.businessName,
          businessDescription: input.businessDescription,
          updatedAt: now,
        },
      },
    );
  }

  await notifyAdmins({
    type: "seller_application",
    title: "New seller application",
    message: `${user.name} applied to sell as "${input.businessName}".`,
    link: "/dashboard/admin/sellers",
  });

  return withId({ _id: insertedId, ...doc });
}

export async function getMyApplication(user: AuthUser) {
  const { apps } = await collections();
  const latest = await apps.findOne({ userId: user.objectId }, { sort: { createdAt: -1 } });
  return latest ? withId(latest) : null;
}

export async function listApplications(options: { status?: SellerStatus; page: number; limit: number; skip: number }) {
  const { users, apps } = await collections();
  const filter = options.status ? { status: options.status } : {};

  const [rows, total] = await Promise.all([
    apps
      .aggregate([
        { $match: filter },
        { $sort: { createdAt: -1 } },
        { $skip: options.skip },
        { $limit: options.limit },
        { $lookup: { from: users.collectionName, localField: "userId", foreignField: "_id", as: "applicant" } },
        { $unwind: { path: "$applicant", preserveNullAndEmptyArrays: true } },
        {
          $set: {
            user: {
              id: { $toString: "$applicant._id" },
              name: "$applicant.name",
              email: "$applicant.email",
              image: "$applicant.image",
              role: "$applicant.role",
            },
          },
        },
        { $project: { applicant: 0 } },
      ])
      .toArray(),
    apps.countDocuments(filter),
  ]);

  return { items: rows.map(withId), meta: pageMeta(total, options.page, options.limit) };
}

export async function reviewApplication(
  admin: AuthUser,
  id: ObjectId,
  decision: "approved" | "rejected",
  reason?: string,
) {
  const { users, apps } = await collections();
  const now = new Date();

  // Atomic transition: only a pending application can be reviewed, and only once.
  const application = await apps.findOneAndUpdate(
    { _id: id, status: "pending" },
    {
      $set: {
        status: decision,
        reviewedBy: admin.objectId,
        reviewedAt: now,
        rejectionReason: decision === "rejected" ? reason || null : null,
      },
    },
    { returnDocument: "after" },
  );
  if (!application) {
    const exists = await apps.findOne({ _id: id }, { projection: { _id: 1 } });
    throw exists
      ? new ApiError(409, "This application was already reviewed", "ALREADY_REVIEWED")
      : new ApiError(404, "Application not found", "NOT_FOUND");
  }

  const target = await users.findOne({ _id: application.userId });
  if (target && target.role !== "admin") {
    if (decision === "approved") {
      await users.updateOne(
        { _id: target._id },
        {
          $set: {
            role: "seller",
            sellerStatus: "approved",
            businessName: application.businessName,
            businessDescription: application.businessDescription,
            updatedAt: now,
          },
        },
      );
      await notify(target._id, {
        type: "seller_application",
        title: "Seller application approved",
        message: "Congratulations! Your seller account is approved. You can now create listings.",
        link: "/dashboard/seller",
      });
    } else {
      // Registered sellers stay sellers with status "rejected"; upgrading buyers simply stay buyers.
      if (target.role === "seller") {
        await users.updateOne({ _id: target._id }, { $set: { sellerStatus: "rejected", updatedAt: now } });
      }
      await notify(target._id, {
        type: "seller_application",
        title: "Seller application rejected",
        message: `Your seller application was rejected.${reason ? ` Reason: ${reason}` : ""}`,
        link: target.role === "seller" ? "/dashboard/seller" : "/dashboard/user/become-seller",
      });
    }
  }

  return withId(application);
}