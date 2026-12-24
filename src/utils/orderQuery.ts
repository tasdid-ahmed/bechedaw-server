import { ORDER_PAYMENT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from "./constants.js";
import { parsePagination } from "./pagination.js";
import { queryText } from "./query.js";

/** A calendar day in Bangladesh (UTC+6), e.g. 2026-12-24. `nextDay` gives the end of that day. */
function dayOf(value: unknown, nextDay = false) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const time = Date.parse(`${value}T00:00:00+06:00`);
  return Number.isNaN(time) ? undefined : new Date(time + (nextDay ? 24 * 60 * 60 * 1000 : 0));
}

/** Filters of every order list. Unknown or malformed values are ignored. */
export const orderListOptions = (query: Record<string, unknown>) => ({
  status: ORDER_STATUSES.find((status) => status === query.status),
  paymentStatus: ORDER_PAYMENT_STATUSES.find((status) => status === query.paymentStatus),
  refund: query.refund === "pending",
  from: dayOf(query.from),
  to: dayOf(query.to, true),
  q: queryText(query.q),
  ...parsePagination(query),
});

export const paymentListOptions = (query: Record<string, unknown>) => ({
  status: PAYMENT_STATUSES.find((status) => status === query.status),
  q: queryText(query.q),
  ...parsePagination(query),
});
