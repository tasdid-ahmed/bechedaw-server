import { readFileSync } from "node:fs";
import type { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { publicListingFilter } from "../services/listing.helpers.js";
import { COLLECTIONS, type ListingCondition, type ListingStatus } from "../utils/constants.js";
import { createListingSchema } from "../validators/listing.validators.js";

// Demo listings for the approved demo seller. Image links live in demo-listing-images.json, under the same keys.
// Safe to run again: it updates text, price and images, and leaves status, views and dates alone.
const SELLER_EMAIL = "seller@bechedaw.com";
const HOUR = 60 * 60 * 1000;

type Demo = {
  key: string;
  title: string;
  description: string;
  price: number;
  category: string;
  condition: ListingCondition;
  location: string;
  views: number;
  isFeatured?: true;
  status?: ListingStatus;
  rejectionReason?: string;
};

const demos: Demo[] = [
  { key: "iphone-13", title: "iPhone 13 128GB Midnight", description: "Bought in 2023 and always kept in a case. Battery health is 87%, Face ID and cameras work perfectly. Comes with the box and cable.", price: 52000, category: "mobile-phones", condition: "used", location: "Dhanmondi, Dhaka", views: 214, isFeatured: true },
  { key: "galaxy-a54", title: "Samsung Galaxy A54 5G 8/256GB", description: "Six months old with official warranty remaining. No scratches on the display, screen protector fitted since day one.", price: 31500, category: "mobile-phones", condition: "like-new", location: "Uttara, Dhaka", views: 156, isFeatured: true },
  { key: "ipad-9", title: "iPad 9th Gen 64GB Wi-Fi", description: "Used for online classes only. Small mark on one corner, the screen is spotless. Charger and a folding cover included.", price: 29000, category: "mobile-phones", condition: "used", location: "Agrabad, Chattogram", views: 88 },
  { key: "thinkpad-t480", title: "Lenovo ThinkPad T480 i5 16GB RAM", description: "Reliable office laptop with a 512GB SSD and a new battery. The keyboard is in great shape. Good for study, coding and office work.", price: 34000, category: "electronics", condition: "refurbished", location: "Mirpur, Dhaka", views: 187, isFeatured: true },
  { key: "canon-200d", title: "Canon EOS 200D with 18-55mm Lens", description: "Shutter count is about 9,000. Includes two batteries, a 64GB card and a carry bag. Ideal for anyone starting photography.", price: 42000, category: "electronics", condition: "used", location: "Zindabazar, Sylhet", views: 132, isFeatured: true },
  { key: "sony-headphones", title: "Sony WH-CH720N Wireless Headphones", description: "Noise cancelling headphones used for about two months. Battery easily lasts a week of commuting. Original box available.", price: 9500, category: "electronics", condition: "like-new", location: "Banani, Dhaka", views: 97 },
  { key: "sofa-set", title: "Three-Seater Fabric Sofa", description: "Comfortable grey sofa from a smoke-free home. The covers are washable and the wooden frame is solid. The buyer arranges transport.", price: 18500, category: "furniture", condition: "used", location: "Bashundhara, Dhaka", views: 143, isFeatured: true },
  { key: "study-table", title: "Wooden Study Table with Drawers", description: "Mehgoni wood table with three drawers and plenty of leg room. Light surface marks, otherwise strong and steady.", price: 6500, category: "furniture", condition: "used", location: "Khulshi, Chattogram", views: 61 },
  { key: "bookshelf", title: "Five-Tier Bookshelf", description: "Slim bookshelf that fits a small room. Bought for a rented flat and used for less than a year. Easy to take apart and move.", price: 4200, category: "furniture", condition: "like-new", location: "Mohammadpur, Dhaka", views: 45 },
  { key: "yamaha-fzs", title: "Yamaha FZS V3 2021", description: "Single owner, 18,000 km, serviced on schedule. Papers and tax token are up to date. Test ride available on request.", price: 195000, category: "vehicles", condition: "used", location: "Rajshahi Sadar, Rajshahi", views: 268, isFeatured: true },
  { key: "mountain-bike", title: "Veloce Mountain Bike 26 inch", description: "21-speed bicycle with disc brakes and front suspension. New tyres fitted last month. Great for daily commuting.", price: 14500, category: "vehicles", condition: "used", location: "Mirpur, Dhaka", views: 79 },
  { key: "hsc-books", title: "HSC Science Textbook Set", description: "Complete set of physics, chemistry, biology and higher maths books with guides. Clean pages with only a few pencil notes.", price: 1800, category: "books", condition: "used", location: "Cumilla Sadar, Cumilla", views: 52 },
  { key: "novel-collection", title: "Humayun Ahmed Novel Collection, 12 Books", description: "Twelve novels in very good condition, read once and kept on a shelf. Sold together as one set only.", price: 2400, category: "books", condition: "like-new", location: "Dhanmondi, Dhaka", views: 118, isFeatured: true },
  { key: "leather-jacket", title: "Men's Genuine Leather Jacket, Size L", description: "Warm brown leather jacket worn for two winters. The lining and zips are in perfect condition and it was cleaned recently.", price: 5500, category: "fashion", condition: "used", location: "Gulshan, Dhaka", views: 74 },
  { key: "walton-fridge", title: "Walton 252L Refrigerator", description: "Four years old and cools perfectly with low power use. Selling because we are moving abroad. Can be tested before you buy.", price: 21000, category: "home-appliances", condition: "used", location: "Boyra, Khulna", views: 103, isFeatured: true },
  { key: "dumbbell-set", title: "Adjustable Dumbbell Set 20kg", description: "Complete home gym set with two bars, eight plates and locks. Used for three months. The plates have no rust.", price: 3800, category: "sports-and-fitness", condition: "like-new", location: "Uttara, Dhaka", views: 66 },
  { key: "gaming-chair", title: "Ergonomic Gaming Chair", description: "High-back chair with adjustable armrests and lumbar cushion. The gas lift works smoothly and there are no tears.", price: 11000, category: "furniture", condition: "used", location: "Banasree, Dhaka", views: 0, status: "pending" },
  { key: "cricket-bat", title: "English Willow Cricket Bat", description: "Full-size bat, knocked in and ready to play. Comes with a fresh grip and a padded cover.", price: 7200, category: "sports-and-fitness", condition: "used", location: "Narayanganj Sadar, Narayanganj", views: 0, status: "rejected", rejectionReason: "The photos do not show the bat clearly. Please add new ones." },
];

/** Every non-empty link, keyed by listing. Unknown keys are reported, because they are usually typos. */
function readImages() {
  const file = new URL("./demo-listing-images.json", import.meta.url);
  const links = JSON.parse(readFileSync(file, "utf8")) as Record<string, string[]>;
  const unknown = Object.keys(links).filter((key) => !demos.some((demo) => demo.key === key));
  if (unknown.length > 0) throw new Error(`Unknown listing in demo-listing-images.json: ${unknown.join(", ")}`);
  return (key: string) => (links[key] ?? []).map((link) => link.trim()).filter(Boolean);
}

async function main() {
  const db = await getDb();
  const imagesFor = readImages();

  const seller = await db.collection(COLLECTIONS.users).findOne({ email: SELLER_EMAIL, role: "seller", sellerStatus: "approved" });
  if (!seller) throw new Error(`${SELLER_EMAIL} is not an approved seller yet. Run "npm run seed:users" first.`);
  const categories = await db.collection(COLLECTIONS.categories).find({ isActive: true }).toArray();
  const categoryIds = new Map<string, ObjectId>(categories.map((category) => [category.slug, category._id]));

  // Check everything before writing anything.
  const problems: string[] = [];
  const skipped: string[] = [];
  const ready = demos.flatMap((demo) => {
    const images = imagesFor(demo.key);
    if (images.length === 0) {
      skipped.push(demo.key);
      return [];
    }
    const categoryId = categoryIds.get(demo.category);
    if (!categoryId) {
      problems.push(`${demo.key}: category "${demo.category}" not found. Run "npm run seed:categories" first.`);
      return [];
    }
    const parsed = createListingSchema.safeParse({ ...demo, images, categoryId: categoryId.toString() });
    if (!parsed.success) {
      problems.push(...parsed.error.issues.map((issue) => `${demo.key}: ${issue.message}`));
      return [];
    }
    return [{ demo, fields: { ...parsed.data, categoryId } }];
  });
  if (problems.length > 0) throw new Error(`Nothing was saved. Please fix:\n  ${problems.join("\n  ")}`);

  const listings = db.collection(COLLECTIONS.listings);
  const now = Date.now();
  for (const { demo, fields } of ready) {
    const { title, ...rest } = fields;
    await listings.updateOne(
      { sellerId: seller._id, title },
      {
        $set: { ...rest, updatedAt: new Date(now) },
        $setOnInsert: {
          status: demo.status ?? "approved",
          rejectionReason: demo.rejectionReason ?? null,
          isFeatured: demo.isFeatured ?? false,
          views: demo.views,
          isDeleted: false,
          // Spread over the past days, so "newest" has a natural order.
          createdAt: new Date(now - demos.indexOf(demo) * 7 * HOUR),
        },
      },
      { upsert: true },
    );
  }

  const live = await listings.countDocuments(await publicListingFilter());
  console.log(`${ready.length} demo listings saved to "${db.databaseName}". ${live} listings are live.`);
  if (skipped.length > 0) console.log(`Skipped, no image links yet: ${skipped.join(", ")}`);
  if (live < 13) console.log("Add images for more listings: Browse needs at least 13 live listings to show 2 pages.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
