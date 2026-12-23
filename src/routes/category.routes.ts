import { Router } from "express";
import { getCategoryBySlug, listPublicCategories } from "../services/category.service.js";
import { ApiError } from "../utils/ApiError.js";

export const categoryRouter = Router();

categoryRouter.get("/", async (_req, res) => {
  res.json({ success: true, data: await listPublicCategories() });
});

categoryRouter.get("/:slug", async (req, res) => {
  const category = await getCategoryBySlug(String(req.params.slug));
  if (!category) throw new ApiError(404, "Category not found", "NOT_FOUND");
  res.json({ success: true, data: category });
});