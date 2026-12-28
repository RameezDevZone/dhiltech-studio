// Start-up shared by the server, the MCP server and CLI commands: the apps, their folders,
// databases and settings, and one-time jobs. bootAll() for the server; boot() for one app.
import { loadApps } from "./apps.mjs";
import { ensureDirs, env } from "./config.mjs";
import { getDb } from "./db.mjs";
import { seedImportantDays } from "./importantDays.mjs";
import { migrateLegacyLibrary } from "./library.mjs";
import { importPageToken } from "./publish/meta.mjs";
import { migrateLegacyQueue } from "./queue.mjs";
import { appIds, profileOf } from "./registry.mjs";
import { importFromEnv, makeYouTubePublicOnce, migrateLegacyTokens, refreshSettings } from "./settingsStore.mjs";
import { ensureLocal } from "./storage.mjs";
import { currentAppId, perApp, runInApp } from "./tenant.mjs";

const booted = perApp(() => null);

export function boot({ log = () => {} } = {}) {
  if (!booted.value) {
    const id = currentAppId();
    booted.value = (async () => {
      await loadApps({ maxAgeMs: 5000 });
      const app = profileOf(id);
      ensureDirs();
      await getDb();
      const imported = await importFromEnv();
      if (imported.length) log(`${app.name}: imported ${imported.length} setting(s) from .env: ${imported.join(", ")}`);
      await refreshSettings();
      // A logo uploaded on another machine comes back from storage.
      for (const f of ["logo", "logo-dark", "icon"]) await ensureLocal(`brand/${f}.png`).catch(() => {});
      if (await makeYouTubePublicOnce()) log(`${app.name}: YouTube uploads switched to public`);
      const q = await migrateLegacyQueue();
      if (q) log(`${app.name}: moved ${q} post(s) from queue.json into MongoDB`);
      if (id === "skillstar" && (await migrateLegacyTokens())) log("Moved social sign-ins from .secrets/tokens.json into MongoDB (encrypted)");
      const prefix = id.toUpperCase().replaceAll("-", "_");
      const page = await importPageToken({ pageId: env(`${prefix}_META_PAGE_ID`), pageToken: env(`${prefix}_META_PAGE_TOKEN`) }).catch((e) => log(`${app.name}: the handed-over Facebook Page token didn't work: ${e.message}`));
      if (page) log(`${app.name}: connected ${page.page}${page.instagram ? ` and ${page.instagram}` : ""} with the handed-over token`);
      const a = await migrateLegacyLibrary();
      if (a) log(`${app.name}: indexed ${a} existing library file(s)`);
      const d = await seedImportantDays();
      if (d) log(`${app.name}: added ${d} important days`);
    })().catch((err) => {
      booted.value = null;
      throw err;
    });
  }
  return booted.value;
}

/** Every app. One app that can't start (a broken setting) must not stop the others. */
export async function bootAll({ log = () => {} } = {}) {
  await loadApps();
  const failed = [];
  for (const id of appIds()) {
    await runInApp(id, () => boot({ log })).catch((err) => {
      failed.push(id);
      log(`✗ ${id} didn't start: ${err.message}`);
    });
  }
  if (failed.length && failed.length === appIds().length) throw new Error("No app could start (see above).");
  return failed;
}
