// /api/ads/…: 📣 Ads of the current app. server.mjs has already checked the host, the login, the X-Studio
// header and the app. Not registered in MCP and never given to an AI (test/ads.test.mjs).
import { rmSync } from "node:fs";

import { checklist, LINKS } from "./checklist.mjs";
import { deleteCampaign, listCampaigns, saveCampaign } from "./campaigns.mjs";
import { addFile, deleteCreative, listCreatives, parseManifest, removeFile, saveCreative, setYoutube, STATUSES } from "./creatives.mjs";
import { earnings, readEarnings } from "./earnings.mjs";
import { checkTexts, cleanTexts, PLACES, TEXTS } from "./places.mjs";

const MB = 1048576;

/** Answers true when it handled the request. */
export async function adsRoutes({ req, res, url, method, parts, send, body, receiveFile, startJob, jobs }) {
  const [a, b, c, d] = parts;
  if (a !== "ads") return false;
  const ok = (v, code = 200) => (send(res, code, v), true);
  const q = (k) => url.searchParams.get(k) || "";
  const is = (m, x) => method === m && b === x;

  if (is("GET", "earnings")) return ok({ ...(await earnings({ days: q("days") })), links: LINKS });
  if (is("POST", "earnings")) {
    const running = [...jobs.values()].find((j) => j.kind === "ads-earnings" && j.status === "running");
    return ok(running || startJob("ads-earnings", (log) => readEarnings({ log })), 202);
  }
  if (is("GET", "checklist")) return ok(checklist());

  if (b === "creatives") {
    if (method === "GET" && !c) return ok({ creatives: await listCreatives(), statuses: STATUSES, texts: TEXTS, places: PLACES });
    if (method === "PUT" && !c) return ok(await saveCreative(await body(req)));
    if (method === "POST" && c === "manifest") return ok({ creatives: parseManifest(await body(req)) });
    if (method === "POST" && c === "check") {
      const { hook, texts } = await body(req);
      return ok({ problems: await checkTexts({ hook, texts: cleanTexts(texts) }) });
    }
    if (method === "DELETE" && c && !d) return ok((await deleteCreative(c), { ok: true }));
    if (c && d === "files") {
      if (method === "POST") {
        const file = await receiveFile(req, 600 * MB);
        try {
          return ok((await addFile(c, { file, filename: decodeURIComponent(String(req.headers["x-filename"] || "video.mp4")) })).creative, 201);
        } finally {
          rmSync(file, { force: true });
        }
      }
      if (method === "PATCH") {
        const { file, youtube } = await body(req);
        return ok(await setYoutube(c, file, youtube));
      }
      if (method === "DELETE") return ok(await removeFile(c, q("file")));
    }
  }
  if (b === "campaigns") {
    if (method === "GET" && !c) return ok(await listCampaigns());
    if (method === "POST" && !c) return ok(await saveCampaign(await body(req)), 201);
    if (method === "PATCH" && c) return ok(await saveCampaign(await body(req), c));
    if (method === "DELETE" && c) return ok((await deleteCampaign(c), { ok: true }));
  }
  return ok({ error: "not found" }, 404);
}
