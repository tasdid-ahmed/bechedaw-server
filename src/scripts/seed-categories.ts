import { getDb } from "../config/db.js";
import { slugify } from "../services/category.service.js";
import { COLLECTIONS } from "../utils/constants.js";

const categories = [
  { name: "Electronics", description: "Laptops, cameras, audio and other gadgets." },
  { name: "Mobile Phones", description: "Smartphones, tablets and accessories." },
  { name: "Furniture", description: "Sofas, beds, tables, chairs and storage." },
  { name: "Vehicles", description: "Cars, motorbikes and bicycles." },
  { name: "Books", description: "Textbooks, novels and study material." },
  { name: "Fashion", description: "Clothing, shoes and accessories." },
  { name: "Home Appliances", description: "Fridges, fans, cookers and kitchen appliances." },
  { name: "Sports & Fitness", description: "Gym gear, sports equipment and outdoor items." },
];

async function main() {
  const collection = (await getDb()).collection(COLLECTIONS.categories);
  const now = new Date();
  for (const category of categories) {
    const slug = slugify(category.name);
    await collection.updateOne(
      { slug },
      {
        $setOnInsert: { name: category.name, slug, description: category.description, image: null, isActive: true, createdAt: now },
        $set: { updatedAt: now },
      },
      { upsert: true },
    );
    console.log(`category ready: ${category.name}`);
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});