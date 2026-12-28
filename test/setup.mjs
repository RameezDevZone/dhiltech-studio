// Shared by the test files for the merged Studio: their own databases and a temp library.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const tmp = mkdtempSync(path.join(os.tmpdir(), "studio-test-"));
export const COMPANY_DB = `dhiltech_studio_test${process.env.TEST_SHARD || "_solo"}`;
process.env.STUDIO_LIBRARY = tmp;
process.env.SKILLSTAR_STUDIO_CATALOG_URL = "http://127.0.0.1:9/none";
const url = new URL(process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27028/");
url.pathname = `/${COMPANY_DB}`;
process.env.MONGO_URL = url.toString();
process.env.STUDIO_SECRET_KEY = "test-secret-key";
delete process.env.STUDIO_PASSWORD;
for (const k of Object.keys(process.env)) if (/^(SKILLSTAR_|DHIL_LUDO_)?(STUDIO_CAPTURE|META_|YOUTUBE_|LINKEDIN_|OPENAI_|GOOGLE_TTS|TTS_|ANTHROPIC_|GEMINI_)/.test(k)) delete process.env[k];

const { runInApp } = await import("../src/tenant.mjs");
const { getDb, getCompanyDb, closeDb } = await import("../src/db.mjs");
const { bootAll } = await import("../src/boot.mjs");
export const APPS = ["skillstar", "dhil-ludo"];
export const inApp = runInApp;
export const ludo = (fn) => () => runInApp("dhil-ludo", fn);
export const star = (fn) => () => runInApp("skillstar", fn);

export async function wipe() {
  const client = (await getCompanyDb()).client;
  for (const { name } of (await client.db().admin().listDatabases({ nameOnly: true })).databases) {
    if (name === COMPANY_DB || name.startsWith(`${COMPANY_DB}_`)) await client.db(name).dropDatabase();
  }
}
export async function start() {
  await wipe();
  await bootAll();
}
export async function stop() {
  await wipe();
  await closeDb();
  const { closeBrowser } = await import("../src/render.mjs");
  await closeBrowser();
  rmSync(tmp, { recursive: true, force: true });
}
export { getDb };
