import { ApiError, GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";

// Shows which Gemini models GEMINI_API_KEY can use, then makes one small test call. The key is never printed.
const key = env.GEMINI_API_KEY;

// Flash models that answer in text: no previews or experiments, and no image, speech or live variants.
const isStableFlash = (name: string) => /flash/.test(name) && !/preview|exp|image|tts|audio|live/.test(name);

async function main() {
  if (!key) throw new Error("GEMINI_API_KEY is not set in .env");
  const ai = new GoogleGenAI({ apiKey: key });

  const names: string[] = [];
  for await (const model of await ai.models.list()) {
    if (model.name && model.supportedActions?.includes("generateContent")) names.push(model.name.replace(/^models\//, ""));
  }
  console.log(`${names.length} models support generateContent:`);
  for (const name of names) console.log(`  ${name}`);

  console.log("");
  for (const model of names.filter(isStableFlash)) {
    try {
      const { text } = await ai.models.generateContent({ model, contents: "Reply with one short sentence that says you are working." });
      if (!text) throw new Error(`${model} answered without any text`);
      console.log(`Test call to ${model}:\n  ${text.trim()}`);
      return;
    } catch (error) {
      // Google still lists retired models that new accounts cannot call. Anything else is a real problem.
      if (!(error instanceof ApiError && error.status === 404)) throw error;
      console.log(`${model} is listed but not available to this key, trying the next one.`);
    }
  }
  throw new Error("No stable Flash model is available to this key");
}

main().catch((error: unknown) => {
  // "fetch failed" alone says nothing; the reason (no internet, a rejected certificate) is in the cause.
  const reason = error instanceof Error && (error.cause as { code?: string } | undefined)?.code;
  const message = (error instanceof Error ? error.message : String(error)) + (reason ? ` (${reason})` : "");
  console.error(`Failed: ${key ? message.replaceAll(key, "[key hidden]") : message}`);
  process.exitCode = 1;
});
