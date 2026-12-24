import type { Content } from "@google/genai";
import { z } from "zod";
import { ApiError } from "../utils/ApiError.js";
import { env } from "./env.js";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
/** Answers when the main model is busy, too slow or retired. */
const BACKUP_MODEL = "gemini-3.1-flash-lite";
const TIMEOUT_MS = 8_000;

/** Google refused the request or the key itself, so another model would not help. */
const REFUSED = [400, 401, 403];

/** Asks Gemini for an answer in the shape of `schema`. Returns null when Google's safety filter blocked the question. */
export async function askGemini<T extends z.ZodType>(system: string, contents: Content[], schema: T): Promise<z.infer<T> | null> {
  if (!env.GEMINI_API_KEY) throw new ApiError(503, "The assistant is switched off right now", "AI_NOT_CONFIGURED");
  // Loaded on first use: the SDK is large, and most requests to this API never need it.
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

  const main = env.GEMINI_MODEL ?? DEFAULT_MODEL;
  // Busy spells at Google are often over in a few seconds, so the main model gets a second chance.
  for (const model of [main, BACKUP_MODEL, main]) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(schema),
          maxOutputTokens: 1024,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        },
      });
      if (!response.text && response.promptFeedback?.blockReason) return null;
      return schema.parse(JSON.parse(response.text ?? ""));
    } catch (error) {
      const { name, status } = error as { name?: string; status?: number };
      console.error(`Gemini (${model}) failed:`, status ?? name);
      if (status && REFUSED.includes(status)) break;
    }
  }
  throw new ApiError(503, "The assistant is busy right now. Please try again in a moment.", "AI_UNAVAILABLE");
}
