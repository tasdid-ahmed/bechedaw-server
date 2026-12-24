import { z } from "zod";
import { toImgbbHost } from "../utils/imgbb.js";

export const httpsUrl = z
  .string()
  .trim()
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "Must be a valid https URL");

/** Spaces and dashes are allowed and removed. */
export const mobileNumber = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^(\+?88)?01[3-9]\d{8}$/, "Enter a valid Bangladeshi mobile number"));

/** Listing and profile images must be on ImgBB: the client only allows that host, and any other would break its pages. */
export const imgbbUrl = httpsUrl.transform(toImgbbHost).refine(
  (value) => URL.canParse(value) && new URL(value).hostname === "i.ibb.co",
  "Use an ImgBB direct image link (https://i.ibb.co/...)",
);
