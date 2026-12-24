export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const pageMeta = (total: number, page: number, limit: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

/** A trimmed search term from the query string, or undefined when it is missing, blank or not plain text. */
export const queryText = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 60) : undefined;

export const containsText = (value: string) => new RegExp(escapeRegex(value), "i");
