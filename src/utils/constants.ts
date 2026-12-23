export const ROLES = ["admin", "user", "seller"] as const;
export type Role = (typeof ROLES)[number];

export const SELLER_STATUSES = ["pending", "approved", "rejected"] as const;
export type SellerStatus = (typeof SELLER_STATUSES)[number];

// BetterAuth is configured with user.modelName = "users" so the collection matches the spec.
export const USERS_COLLECTION = "users";

export const COLLECTIONS = {
  users: USERS_COLLECTION,
  sellerApplications: "sellerApplications",
  categories: "categories",
  notifications: "notifications",
  listings: "listings",
  orders: "orders",
  payments: "payments",
  reviews: "reviews",
} as const;