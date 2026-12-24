import type { Document, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { COLLECTIONS } from "../utils/constants.js";
import { withId } from "../utils/serialize.js";
import { publicListingFilter } from "./listing.helpers.js";

export const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function slugFor(name: string) {
  const slug = slugify(name);
  if (!slug) throw new ApiError(400, "Category name must contain letters or numbers", "VALIDATION_ERROR");
  return slug;
}

type CategoryInput = { name?: string; description?: string; image?: string | null; isActive?: boolean };

const collection = async () => (await getDb()).collection(COLLECTIONS.categories);

/** Adds listingCount: the listings matching the filter, or all of them (admin view). */
const countStages = (listingFilter: Document = {}) => [
  {
    $lookup: {
      from: COLLECTIONS.listings,
      let: { id: "$_id" },
      pipeline: [
        { $match: { $expr: { $eq: ["$categoryId", "$$id"] }, ...listingFilter } },
        { $count: "n" },
      ],
      as: "counts",
    },
  },
  { $addFields: { listingCount: { $ifNull: [{ $first: "$counts.n" }, 0] } } },
  { $project: { counts: 0 } },
];

const isDuplicate = (error: unknown) => (error as { code?: number }).code === 11000;

export async function listPublicCategories() {
  const rows = await (await collection())
    .aggregate([{ $match: { isActive: true } }, { $sort: { name: 1 } }, ...countStages(await publicListingFilter())])
    .toArray();
  return rows.map(withId);
}

export async function getCategoryBySlug(slug: string) {
  const rows = await (await collection())
    .aggregate([{ $match: { slug, isActive: true } }, ...countStages(await publicListingFilter())])
    .toArray();
  return rows[0] ? withId(rows[0]) : null;
}

export async function listAdminCategories() {
  const rows = await (await collection())
    .aggregate([{ $sort: { createdAt: -1 } }, ...countStages()])
    .toArray();
  return rows.map(withId);
}

export async function createCategory(input: CategoryInput & { name: string }) {
  const now = new Date();
  const doc = {
    name: input.name,
    slug: slugFor(input.name),
    description: input.description ?? "",
    image: input.image || null,
    isActive: input.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  };
  try {
    const { insertedId } = await (await collection()).insertOne(doc);
    return withId({ _id: insertedId, ...doc, listingCount: 0 });
  } catch (error) {
    if (isDuplicate(error)) throw new ApiError(409, "A category with this name already exists", "DUPLICATE");
    throw error;
  }
}

export async function updateCategory(id: ObjectId, input: CategoryInput) {
  const changes: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    changes.name = input.name;
    changes.slug = slugFor(input.name);
  }
  if (input.description !== undefined) changes.description = input.description;
  if (input.image !== undefined) changes.image = input.image || null;
  if (input.isActive !== undefined) changes.isActive = input.isActive;

  try {
    const updated = await (await collection()).findOneAndUpdate({ _id: id }, { $set: changes }, { returnDocument: "after" });
    if (!updated) throw new ApiError(404, "Category not found", "NOT_FOUND");
    return withId(updated);
  } catch (error) {
    if (isDuplicate(error)) throw new ApiError(409, "A category with this name already exists", "DUPLICATE");
    throw error;
  }
}

export async function deleteCategory(id: ObjectId) {
  const db = await getDb();
  const used = await db.collection(COLLECTIONS.listings).countDocuments({ categoryId: id });
  if (used > 0) {
    throw new ApiError(
      409,
      `This category has ${used} listing${used === 1 ? "" : "s"} and cannot be deleted. Deactivate it instead.`,
      "CATEGORY_IN_USE",
    );
  }
  const result = await db.collection(COLLECTIONS.categories).deleteOne({ _id: id });
  if (result.deletedCount === 0) throw new ApiError(404, "Category not found", "NOT_FOUND");
  return { id: id.toString() };
}