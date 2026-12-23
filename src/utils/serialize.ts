import type { Document } from "mongodb";

/** Renames Mongo's _id to a string id. Dates inside serialize to strings in JSON automatically. */
export const withId = <T extends Document>(doc: T) => {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
};