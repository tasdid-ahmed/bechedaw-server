import { MongoClient, type Db } from "mongodb";
import { attachDatabasePool } from "@vercel/functions";
import { env } from "./env.js";

type MongoState = { client: MongoClient; ready: Promise<MongoClient>; stale: boolean };
const globalForMongo = globalThis as unknown as { _bechedawMongo?: MongoState };

function createState(): MongoState {
  const client = new MongoClient(env.MONGODB_URI, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 6000,
    connectTimeoutMS: 6000,
    family: 4, // IPv4 only: avoids slow dual-stack lookups in serverless
  });
  attachDatabasePool(client);
  const state: MongoState = { client, stale: false, ready: Promise.resolve(client) };
  // A failed first connect or a closed topology never recovers by itself: mark stale so the next call rebuilds.
  state.ready = client.connect().catch((error) => {
    state.stale = true;
    throw error;
  });
  client.on("topologyClosed", () => {
    state.stale = true;
  });
  return state;
}

export async function getDb(): Promise<Db> {
  let state = globalForMongo._bechedawMongo;
  if (!state || state.stale) {
    const previous = state;
    state = createState();
    globalForMongo._bechedawMongo = state;
    void previous?.client.close().catch(() => undefined);
  }
  const client = await state.ready;
  return client.db(env.MONGODB_DB);
}