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
// "approved" is what the public sees; the UI may label it "active", but "active" is never stored.
export const LISTING_STATUSES = ["pending", "approved", "rejected", "sold"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const LISTING_CONDITIONS = ["new", "like-new", "used", "refurbished"] as const;
export type ListingCondition = (typeof LISTING_CONDITIONS)[number];

/** While an order has one of these statuses, its listing cannot be edited or deleted. */
export const OPEN_ORDER_STATUSES = ["pending", "confirmed", "shipped"] as const;

export const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"] as const;
export const ORDER_PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"] as const;
