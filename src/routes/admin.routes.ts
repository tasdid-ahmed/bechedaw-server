import { Router, type Response } from "express";
import { requireRole } from "../middlewares/requireRole.js";
import { verifyToken } from "../middlewares/verifyToken.js";
import { listAllListings, removeListingAsAdmin, reviewListing, setFeatured } from "../services/adminListing.service.js";
import { getUserDetails, listAccounts, promoteToSeller, setBanned } from "../services/adminUsers.service.js";
import { createCategory, deleteCategory, listAdminCategories, updateCategory } from "../services/category.service.js";
import { listAllOrders } from "../services/order.service.js";
import { listPayments } from "../services/payment.service.js";
import { approveRefund, rejectRefund } from "../services/refund.service.js";
import { listAllReviews, removeReview } from "../services/review.service.js";
import { listApplications, reviewApplication } from "../services/sellerApplication.service.js";
import { LISTING_STATUSES, SELLER_STATUSES } from "../utils/constants.js";
import { toObjectId } from "../utils/objectId.js";
import { orderListOptions, paymentListOptions } from "../utils/orderQuery.js";
import { parsePagination } from "../utils/pagination.js";
import { queryText } from "../utils/query.js";
import { createCategorySchema, updateCategorySchema } from "../validators/category.validators.js";
import { rejectListingSchema } from "../validators/listing.validators.js";
import { rejectRefundSchema } from "../validators/order.validators.js";
import { decisionSchema } from "../validators/sellerApplication.validators.js";

export const adminRouter = Router();
adminRouter.use(verifyToken, requireRole("admin"));

const statusOf = (value: unknown) => SELLER_STATUSES.find((status) => status === value);
const sendList = <T>(res: Response, result: { items: T[]; meta: unknown }) =>
  res.json({ success: true, data: result.items, meta: result.meta });

// ---- Seller applications
adminRouter.get("/seller-applications", async (req, res) => {
  sendList(res, await listApplications({ status: statusOf(req.query.status), ...parsePagination(req.query) }));
});

adminRouter.patch("/seller-applications/:id/approve", async (req, res) => {
  const data = await reviewApplication(req.user!, toObjectId(req.params.id, "application id"), "approved");
  res.json({ success: true, message: "Seller application approved", data });
});

adminRouter.patch("/seller-applications/:id/reject", async (req, res) => {
  const { reason } = decisionSchema.parse(req.body ?? {});
  const data = await reviewApplication(req.user!, toObjectId(req.params.id, "application id"), "rejected", reason);
  res.json({ success: true, message: "Seller application rejected", data });
});

// ---- Users and sellers
adminRouter.get("/users", async (req, res) => {
  sendList(res, await listAccounts({ role: "user", q: queryText(req.query.q), ...parsePagination(req.query) }));
});

adminRouter.get("/sellers", async (req, res) => {
  sendList(
    res,
    await listAccounts({
      role: "seller",
      status: statusOf(req.query.status),
      q: queryText(req.query.q),
      ...parsePagination(req.query),
    }),
  );
});

adminRouter.get("/users/:id", async (req, res) => {
  res.json({ success: true, data: await getUserDetails(toObjectId(req.params.id, "user id")) });
});

adminRouter.patch("/users/:id/ban", async (req, res) => {
  const data = await setBanned(req.user!, toObjectId(req.params.id, "user id"), true);
  res.json({ success: true, message: "User banned", data });
});

adminRouter.patch("/users/:id/unban", async (req, res) => {
  const data = await setBanned(req.user!, toObjectId(req.params.id, "user id"), false);
  res.json({ success: true, message: "User unbanned", data });
});

adminRouter.patch("/users/:id/promote-seller", async (req, res) => {
  const data = await promoteToSeller(req.user!, toObjectId(req.params.id, "user id"));
  res.json({ success: true, message: "User promoted to seller", data });
});

// ---- Categories
adminRouter.get("/categories", async (_req, res) => {
  res.json({ success: true, data: await listAdminCategories() });
});

adminRouter.post("/categories", async (req, res) => {
  const input = createCategorySchema.parse(req.body);
  res.status(201).json({ success: true, message: "Category created", data: await createCategory(input) });
});

adminRouter.patch("/categories/:id", async (req, res) => {
  const input = updateCategorySchema.parse(req.body);
  const data = await updateCategory(toObjectId(req.params.id, "category id"), input);
  res.json({ success: true, message: "Category updated", data });
});

adminRouter.delete("/categories/:id", async (req, res) => {
  const data = await deleteCategory(toObjectId(req.params.id, "category id"));
  res.json({ success: true, message: "Category deleted", data });
});

// ---- Listings
adminRouter.get("/listings", async (req, res) => {
  sendList(
    res,
    await listAllListings({
      status: LISTING_STATUSES.find((status) => status === req.query.status),
      sellerId: req.query.seller ? toObjectId(req.query.seller, "seller id") : undefined,
      q: queryText(req.query.q),
      sort: queryText(req.query.sort),
      ...parsePagination(req.query),
    }),
  );
});

adminRouter.patch("/listings/:id/approve", async (req, res) => {
  const data = await reviewListing(toObjectId(req.params.id, "listing id"), "approved");
  res.json({ success: true, message: "Listing approved", data });
});

adminRouter.patch("/listings/:id/reject", async (req, res) => {
  const { reason } = rejectListingSchema.parse(req.body ?? {});
  const data = await reviewListing(toObjectId(req.params.id, "listing id"), "rejected", reason);
  res.json({ success: true, message: "Listing rejected", data });
});

adminRouter.patch("/listings/:id/feature", async (req, res) => {
  const data = await setFeatured(toObjectId(req.params.id, "listing id"), true);
  res.json({ success: true, message: "Listing featured", data });
});

adminRouter.patch("/listings/:id/unfeature", async (req, res) => {
  const data = await setFeatured(toObjectId(req.params.id, "listing id"), false);
  res.json({ success: true, message: "Listing no longer featured", data });
});

adminRouter.delete("/listings/:id", async (req, res) => {
  const data = await removeListingAsAdmin(toObjectId(req.params.id, "listing id"));
  res.json({ success: true, message: "Listing removed", data });
});

// ---- Orders and payments
adminRouter.get("/orders", async (req, res) => {
  const { seller, buyer } = req.query;
  sendList(
    res,
    await listAllOrders(orderListOptions(req.query), {
      ...(seller ? { sellerId: toObjectId(seller, "seller id") } : {}),
      ...(buyer ? { buyerId: toObjectId(buyer, "buyer id") } : {}),
    }),
  );
});

adminRouter.patch("/orders/:id/refund/approve", async (req, res) => {
  const data = await approveRefund(req.user!, toObjectId(req.params.id, "order id"));
  res.json({ success: true, message: "Refund sent to the buyer", data });
});

adminRouter.patch("/orders/:id/refund/reject", async (req, res) => {
  const { reason } = rejectRefundSchema.parse(req.body ?? {});
  const data = await rejectRefund(req.user!, toObjectId(req.params.id, "order id"), reason);
  res.json({ success: true, message: "Refund request rejected", data });
});

adminRouter.get("/transactions", async (req, res) => {
  sendList(res, await listPayments({ filter: {}, withPeople: true, ...paymentListOptions(req.query) }));
});

// ---- Reviews
adminRouter.get("/reviews", async (req, res) => {
  sendList(
    res,
    await listAllReviews({
      rating: [1, 2, 3, 4, 5].find((stars) => String(stars) === req.query.rating),
      removed: req.query.status === "removed" ? true : req.query.status === "visible" ? false : undefined,
      q: queryText(req.query.q),
      ...parsePagination(req.query),
    }),
  );
});

adminRouter.delete("/reviews/:id", async (req, res) => {
  const data = await removeReview(req.user!, toObjectId(req.params.id, "review id"));
  res.json({ success: true, message: "Review removed", data });
});
