import { Router } from "express";
import { requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { addToWishlist, listWishlist, removeFromWishlist, savedIds } from "../services/wishlist.service.js";
import { toObjectId } from "../utils/objectId.js";
import { parsePagination } from "../utils/pagination.js";

export const wishlistRouter = Router();
wishlistRouter.use(verifyToken, requireRole("user", "seller"));

wishlistRouter.get("/", async (req, res) => {
  const { items, meta } = await listWishlist(req.user!, parsePagination(req.query, 12));
  res.json({ success: true, data: items, meta });
});

/** Only the ids, so listing cards know which hearts to fill. */
wishlistRouter.get("/ids", async (req, res) => {
  res.json({ success: true, data: await savedIds(req.user!) });
});

wishlistRouter.post("/:listingId", async (req, res) => {
  await addToWishlist(req.user!, toObjectId(req.params.listingId, "listing id"));
  res.json({ success: true, message: "Saved to your wishlist" });
});

wishlistRouter.delete("/:listingId", async (req, res) => {
  await removeFromWishlist(req.user!, toObjectId(req.params.listingId, "listing id"));
  res.json({ success: true, message: "Removed from your wishlist" });
});
