const BANGLA_ZERO = "০".charCodeAt(0);
const toLatinDigits = (text: string) => text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - BANGLA_ZERO));

const D = "[0-9০-৯]";
const CONTACTS = new RegExp(
  [
    String.raw`https?:\/\/\S+|www\.\S+`,
    String.raw`[\w.+-]+@[\w-]+\.[\w.-]+`,
    // Bangladeshi mobile numbers, with or without +88, spaces and dashes.
    String.raw`(?:\+?(?:88|৮৮)[\s-]?)?[0০][\s-]?[1১][\s-]?[3-9৩-৯](?:[\s-]?${D}){8}`,
  ].join("|"),
  "gi",
);

/** Takes out links, email addresses and mobile numbers. */
export const withoutContacts = (text: string) => text.replace(CONTACTS, "[removed]");

const AMOUNT = /(\d[\d,]*(?:\.\d+)?)(?:\s*(?:(k|thousand|hazar|hajar|lakh|lac)\b|(হাজার|লাখ|লক্ষ)))?/gi;
const multiplier = (unit: string | undefined) => (!unit ? 1 : /^(la|লা|লক্ষ)/i.test(unit) ? 100_000 : 1_000);

/** Every number of 100 or more, so "30,000", "30k", "30 thousand" and "৩০ হাজার" are all 30000. */
export function amountsIn(text: string): number[] {
  return [...toLatinDigits(text).matchAll(AMOUNT)]
    .map(([, digits, latin, bangla]) => Math.round(Number(digits!.replace(/,/g, "")) * multiplier(latin ?? bangla)))
    .filter((amount) => amount >= 100);
}
