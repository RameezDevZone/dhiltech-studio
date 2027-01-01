#!/usr/bin/env node
// Dhil Tech Studio command line. In Docker, prefix with: docker compose exec studio node bin/studio.mjs …
// Commands about one app need --app <id> (studio apps lists them).
//
//   studio apps                  the apps in this Studio
//   studio serve                 review page + Settings + scheduler (+ /mcp)
//   studio mcp --app <id>        MCP server for Claude Code / Claude Desktop (stdio), one app each
//   studio import-ludo <posts.json> [media.json] --app dhil-ludo   posts from DHIL Ludo's old Social Studio (docs/moving-in.md)
//   studio moved-in --app skillstar   run by scripts/move-in-skillstar.sh
//   studio share-settings --app <id>   its AI keys, storage and MCP token become every app's
//   studio setup                 .env with a fresh secret key, capture kit, browser, /promo skill
//   studio doctor                what's configured, what's missing
//   studio capture web|app       fresh QA screens
//   studio auth meta --token T   connect Instagram + Facebook (or use Settings)
//   studio plan-week [YYYY-MM-DD]
//   studio publish <post-id>     publish an approved post now
//   studio ads-import <folder> --app <id>   ad videos and their texts from creatives.json (docs/ads.md)
//   studio render <spec.json>    render a poster ({template,data,formats,langs}) or video ({storyboard})
import { spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { bootstrap, REPO_ROOT, settings, STUDIO_ROOT } from "../src/config.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const { values: flags, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { app: { type: "string" }, token: { type: "string" }, page: { type: "string" }, only: { type: "string" }, device: { type: "string" }, video: { type: "boolean" } } });

const ok = (b) => (b ? "✅" : "⬜");
// Picks the app for a one-app command. No default: a command must say whose posts it touches.
const booted = async ({ quiet = false } = {}) => {
  const { bootAll } = await import("../src/boot.mjs");
  await bootAll({ log: quiet ? () => {} : console.log });
  const { appIds, hasApp } = await import("../src/registry.mjs");
  if (!flags.app || !hasApp(flags.app)) throw new Error(`Which app? Add --app ${appIds().join(" | --app ")}`);
  (await import("../src/tenant.mjs")).setDefaultApp(flags.app);
};
const done = async () => {
  const { closeDb } = await import("../src/db.mjs");
  await closeDb();
};

async function main() {
  switch (cmd) {
    case undefined:
    case "serve": {
      const { startServer } = await import("../src/server.mjs");
      await startServer();
      return;
    }
    case "apps": {
      const { loadApps, profileOf } = await import("../src/apps.mjs");
      for (const id of await loadApps()) console.log(`${id.padEnd(20)} ${profileOf(id).name}`);
      await done();
      return;
    }
    case "import-ludo": {
      await booted();
      const { importLudoPosts } = await import("../src/importLudo.mjs");
      console.log(await importLudoPosts(...positionals.slice(0, 2).map((f) => readFileSync(f, "utf8"))));
      await done();
      return;
    }
    case "ads-import": {
      if (!positionals[0]) throw new Error("Which folder? studio ads-import <folder> --app <id>");
      await booted();
      const { importFolder } = await import("../src/ads/creatives.mjs");
      await importFolder(path.resolve(positionals[0]), { log: console.log });
      await done();
      return;
    }
    case "moved-in": {
      // After scripts/move-in-skillstar.sh: files are on this computer, and nothing posts by itself
      // until the owner has switched the old Studio off and turns this back on.
      await booted();
      const { saveSettings } = await import("../src/settingsStore.mjs");
      const { brand } = await import("../src/brand.mjs");
      const { listPosts } = await import("../src/queue.mjs");
      await saveSettings({ "schedule.auto": false, "storage.driver": "local" }, { by: "moving in" });
      console.log(`${brand.name}: ${(await listPosts()).length} posts here. Posting is OFF (Settings → General → "Post approved items at their time"): turn it on only after the old Studio is switched off, or both would post.`);
      if (settings.brokenSecrets.length) console.log(`These saved keys can't be read with this STUDIO_SECRET_KEY, enter them again: ${settings.brokenSecrets.join(", ")}`);
      await done();
      return;
    }
    case "share-settings": {
      await booted();
      const { shareSettings } = await import("../src/settingsStore.mjs");
      const ids = await shareSettings();
      console.log(ids.length ? `Every app can use these now: ${ids.join(", ")}` : "Nothing to share: the shared settings are already there.");
      await done();
      return;
    }
    case "mcp": {
      // stdout belongs to the protocol.
      await booted({ quiet: true });
      const { startMcp } = await import("../src/mcp.mjs");
      await startMcp();
      return;
    }
    case "setup": {
      const envFile = path.join(STUDIO_ROOT, ".env");
      if (!existsSync(envFile)) {
        copyFileSync(path.join(STUDIO_ROOT, ".env.example"), envFile);
        console.log("• Created .env");
      }
      const text = readFileSync(envFile, "utf8");
      if (!/^STUDIO_SECRET_KEY=\S+/m.test(text)) {
        const { newSecretKey } = await import("../src/secretbox.mjs");
        appendFileSync(envFile, `${text.endsWith("\n") ? "" : "\n"}STUDIO_SECRET_KEY=${newSecretKey()}\n`);
        console.log("• Added a new STUDIO_SECRET_KEY to .env (it encrypts your API keys in the database: back it up).");
      }
      for (const id of readdirSync(path.join(STUDIO_ROOT, "apps"))) {
        const kit = path.join(STUDIO_ROOT, "apps", id, "media-kit");
        if (!existsSync(path.join(kit, "package.json"))) continue;
        console.log(`• Installing ${id}'s web capture kit…`);
        spawnSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: kit, stdio: "inherit", shell: process.platform === "win32" });
      }
      console.log("• Installing Playwright's Chromium (once, about 120 MB)…");
      spawnSync("npx", ["playwright", "install", "chromium"], { cwd: STUDIO_ROOT, stdio: "inherit", shell: process.platform === "win32" });
      const skillDir = path.join(REPO_ROOT, ".claude", "skills", "promo");
      mkdirSync(skillDir, { recursive: true });
      for (const file of readdirSync(path.join(STUDIO_ROOT, "claude-skill"))) copyFileSync(path.join(STUDIO_ROOT, "claude-skill", file), path.join(skillDir, file));
      console.log(`• Installed the /promo skill for Claude Code (${path.relative(REPO_ROOT, skillDir)}).`);
      console.log("\nNext: `docker compose up -d` (the database), `npm run studio`, then open http://localhost:4747.");
      return;
    }
    case "doctor": {
      const { appCaptureReady } = await import("../src/capture.mjs");
      let dbOk = true;
      let dbErr = "";
      try {
        const { bootAll } = await import("../src/boot.mjs");
        await bootAll({ log: console.log });
      } catch (e) {
        dbOk = false;
        dbErr = e.message;
      }
      const ff = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
      const app = appCaptureReady();
      const chromium = await import("playwright").then((m) => existsSync(m.chromium.executablePath())).catch(() => false);
      const mcpJson = existsSync(path.join(REPO_ROOT, ".mcp.json")) && readFileSync(path.join(REPO_ROOT, ".mcp.json"), "utf8").includes("bin/studio.mjs");
      console.log(`Dhil Tech Studio doctor
${ok(!!bootstrap.secretKey)} STUDIO_SECRET_KEY in .env${bootstrap.secretKey ? "" : " (npm run setup)"}
${ok(dbOk)} MongoDB ${dbOk ? bootstrap.mongoUrl.replace(/\/\/[^@]*@/, "//***@") : `— ${dbErr}`}
${ok(chromium)} Chromium for rendering
${ok(ff.status === 0)} ffmpeg${ff.status === 0 ? "" : " (Windows: winget install Gyan.FFmpeg · Mac: brew install ffmpeg · Linux: sudo apt install ffmpeg)"}
${ok(!!app.maestro)} Maestro ${app.maestro || "(only for app captures)"} · phones over USB: ${app.devices.join(", ") || "none"}
${ok(mcpJson)} Claude Code MCP entry (.mcp.json)`);
      if (!dbOk) return;
      const { appIds } = await import("../src/registry.mjs");
      const { runInApp } = await import("../src/tenant.mjs");
      const { brand, has } = await import("../src/brand.mjs");
      for (const id of flags.app ? [flags.app] : appIds()) await runInApp(id, async () => {
        const { connections } = await import("../src/publish/index.mjs");
        const { loadCatalog } = await import("../src/facts.mjs");
        const c = await connections();
        const cat = has("exams") ? await loadCatalog({ refresh: true }) : null;
        console.log(`
── ${brand.name}
${ok(settings.captureEmail && settings.capturePassword)} QA capture login → ${settings.captureBaseUrl}
${cat ? `${ok(!cat.error)} Live exam catalog: ${cat.families.length} families${cat.error ? ` (${cat.error})` : ""}
` : ""}${ok(true)} Storage: ${settings.storage.driver}${settings.storage.driver === "s3" ? ` (s3://${settings.storage.bucket}/${settings.storage.prefix})` : ""}
${ok(settings.ai.textProvider !== "none")} Caption writer: ${settings.ai.textProvider}
${ok(settings.ai.imageProvider !== "none")} Picture maker: ${settings.ai.imageProvider}
${ok(settings.ai.voiceProvider !== "none")} Voice-over: ${settings.ai.voiceProvider}
${ok(c.instagram_facebook.connected)} Instagram + Facebook ${c.instagram_facebook.connected ? `(${c.instagram_facebook.page}, ${c.instagram_facebook.instagram || "no Instagram linked"})` : ""}
${ok(c.youtube.connected)} YouTube ${c.youtube.connected ? `(uploads ${c.youtube.privacy})` : ""}
${ok(c.linkedin.connected)} LinkedIn ${c.linkedin.connected ? `(${c.linkedin.author}, ${c.linkedin.expiresInDays} days left${c.linkedin.expiresInDays < 10 ? " — reconnect soon!" : ""})` : ""}`);
      });
      await done();
      return;
    }
    case "capture": {
      await booted();
      const { captureApp, captureWeb } = await import("../src/capture.mjs");
      const what = positionals[0] || "web";
      const r = what === "app" ? await captureApp({ device: flags.device, onLine: console.log }) : await captureWeb({ only: flags.only?.split(","), video: flags.video, onLine: console.log });
      console.log(JSON.stringify(r, null, 2));
      await done();
      return;
    }
    case "auth": {
      await booted();
      if (positionals[0] === "meta") {
        const { connectMeta } = await import("../src/publish/meta.mjs");
        console.log(await connectMeta({ userToken: flags.token, pageId: flags.page }));
      } else {
        console.log(`Connect ${positionals[0] || "YouTube / LinkedIn"} on the Settings page (${bootstrap.publicUrl}/?app=${flags.app}&tab=settings): it signs in through your browser.`);
      }
      await done();
      return;
    }
    case "plan-week": {
      await booted();
      const { planWeek } = await import("../src/planner.mjs");
      console.log(JSON.stringify(await planWeek({ start: positionals[0] }), null, 2));
      await done();
      return;
    }
    case "publish": {
      await booted();
      const { publishPost } = await import("../src/publish/index.mjs");
      const post = await publishPost(positionals[0], { log: console.log });
      console.log(post.status, JSON.stringify(post.results, null, 2));
      await done();
      return;
    }
    case "render": {
      await booted();
      const spec = JSON.parse(readFileSync(positionals[0], "utf8"));
      const { closeBrowser } = await import("../src/render.mjs");
      if (spec.storyboard) {
        const { renderVideo } = await import("../src/video.mjs");
        console.log(await renderVideo({ ...spec, onProgress: ({ frame, frames }) => process.stdout.write(`\r${frame}/${frames}`) }));
      } else {
        const { renderPoster } = await import("../src/poster.mjs");
        console.log(JSON.stringify(await renderPoster(spec), null, 2));
      }
      await closeBrowser();
      await done();
      return;
    }
    default:
      console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  }
}

main().catch(async (err) => {
  console.error(`✗ ${err.message}`);
  await done().catch(() => {});
  process.exit(1);
});
