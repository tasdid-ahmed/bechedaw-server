import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { router } from "./routes/index.js";
import { stripeWebhook } from "./controllers/webhook.controller.js";
import { errorHandler, notFound } from "./middlewares/errorHandler.js";

const app = express();

// Vercel sits in front of the app. This makes req.protocol "https" there, which the Stripe return address needs.
app.set("trust proxy", 1);

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

// Stripe signs the exact bytes it sends, so this route needs the raw body and must stay above express.json().
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), stripeWebhook);

app.use(express.json({ limit: "100kb" }));

app.use("/api", router);
app.use(notFound);
app.use(errorHandler);

export default app;