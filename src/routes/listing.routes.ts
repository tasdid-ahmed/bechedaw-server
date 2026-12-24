import { Router } from "express";
import { listFeatured, searchListings, viewListing } from "../services/publicListing.service.js";
import { toObjectId } from "../utils/objectId.js";

export const listingRouter = Router();

listingRouter.get("/", async (req, res) => {
  const { items, meta } = await searchListings(req.query);
  res.json({ success: true, data: items, meta });
});

listingRouter.get("/featured", async (_req, res) => {
  res.json({ success: true, data: await listFeatured() });
});

listingRouter.get("/:id", async (req, res) => {
  const data = await viewListing(toObjectId(req.params.id, "listing id"), req.query.count !== "false");
  res.json({ success: true, data });
});
