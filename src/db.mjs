// MongoDB. One database per app (posts, assets, people, settings, sealed secrets, results…)
// plus the company database, which holds the list of apps and what they all share (AI keys,
// storage). col() is always the current app's; companyCol() is the shared one.
// On a laptop the compose file publishes MongoDB on 127.0.0.1:27028.
import { MongoClient } from "mongodb";

import { bootstrap } from "./config.mjs";
import { currentAppId } from "./tenant.mjs";

let clientPromise = null;
let client = null;
const ready = new Map(); // database name → Promise<Db> with its indexes made

function connect() {
  if (!clientPromise) {
    client = new MongoClient(bootstrap.mongoUrl, { serverSelectionTimeoutMS: 6000 });
    clientPromise = client.connect().catch((err) => {
      clientPromise = null;
      throw new Error(`Can't reach MongoDB at ${bootstrap.mongoUrl.replace(/\/\/[^@]*@/, "//***@")}: ${err.message}. Start it with \`docker compose up -d mongo\`.`);
    });
  }
  return clientPromise;
}

async function open(name, indexes) {
  const db = (await connect()).db(name);
  await indexes(db);
  return db;
}

function database(name, indexes) {
  if (!ready.has(name)) {
    ready.set(name, open(name, indexes).catch((err) => {
      ready.delete(name);
      throw err;
    }));
  }
  return ready.get(name);
}

const companyDbName = () => new URL(bootstrap.mongoUrl).pathname.slice(1) || "dhiltech_studio";
export const appDbName = (id) => `${companyDbName()}_${id.replaceAll("-", "_")}`;

/** The current app's own database. */
export const getDb = () =>
  database(appDbName(currentAppId()), (db) =>
    Promise.all([
      db.collection("posts").createIndex({ date: 1 }),
      db.collection("posts").createIndex({ status: 1 }),
      db.collection("assets").createIndex({ source: 1, createdAt: -1 }),
      db.collection("assets").createIndex({ scene: 1, device: 1 }),
      db.collection("aso_history").createIndex({ store: 1, locale: 1, at: -1 }),
      db.collection("aso_ranks").createIndex({ term: 1, store: 1, country: 1, at: -1 }),
    ]),
  );

/** The company database: the apps, and settings every app shares. */
export const getCompanyDb = () => database(companyDbName(), async () => {});

export const col = async (name) => (await getDb()).collection(name);
export const companyCol = async (name) => (await getCompanyDb()).collection(name);

export async function closeDb() {
  const c = client;
  client = null;
  clientPromise = null;
  ready.clear();
  await c?.close().catch(() => {});
}

// One-time jobs (migrations) across processes: the first to insert the marker runs it.
export async function claimOnce(key) {
  try {
    await (await col("markers")).insertOne({ _id: key, at: new Date() });
    return true;
  } catch (err) {
    if (err.code === 11000) return false;
    throw err;
  }
}
