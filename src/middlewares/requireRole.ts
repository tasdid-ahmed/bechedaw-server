import type { RequestHandler } from "express";
import { ApiError } from "../utils/ApiError.js";
import type { Role } from "../utils/constants.js";

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    if (!roles.includes(req.user.role)) {
      throw new ApiError(403, "You do not have permission to perform this action", "FORBIDDEN");
    }
    next();
  };

/** Seller-only APIs: role must be seller AND sellerStatus approved. Pending/rejected sellers get 403. */
export const requireApprovedSeller: RequestHandler = (req, _res, next) => {
  if (!req.user) throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
  if (req.user.role !== "seller") {
    throw new ApiError(403, "Only sellers can perform this action", "FORBIDDEN");
  }
  if (req.user.sellerStatus !== "approved") {
    throw new ApiError(403, "Your seller account is not approved yet", "SELLER_NOT_APPROVED");
  }
  next();
};