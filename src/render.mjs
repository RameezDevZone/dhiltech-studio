// One headless Chromium shared by posters and videos. Pages are loaded from a
// temp file (not setContent) so file:// fonts, screenshots and clips all load.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

import { chromium } from "playwright";

import { paths, settings } from "./config.mjs";

let browserPromise = null;
let openPages = 0; // pages being used right now, by any app
let closeWhenFree = false;

export async function getBrowser() {
  if (!browserPromise) {
    // A remote Playwright browser server (Settings → Capture) can stand in for the
    // built-in Chromium. Pages load file:// URLs, so it must share this filesystem
    // (e.g. a sidecar container with the same library volume).
    browserPromise = settings.browserWsEndpoint
      ? chromium.connect(settings.browserWsEndpoint)
      : chromium.launch({ args: ["--allow-file-access-from-files", "--autoplay-policy=no-user-gesture-required"] });
    browserPromise.catch(() => {
      browserPromise = null;
    });
  }
  return browserPromise;
}

/** Closes the shared browser, once nobody is using it: another app's reel may be halfway through. */
export async function closeBrowser() {
  if (!browserPromise) return;
  if (openPages > 0) {
    closeWhenFree = true;
    return;
  }
  closeWhenFree = false;
  const closing = browserPromise;
  browserPromise = null; // first, so a page opened from here on gets a new browser
  const b = await closing.catch(() => null);
  await b?.close().catch(() => {});
}

async function releasePage() {
  openPages -= 1;
  if (openPages === 0 && closeWhenFree) await closeBrowser();
}

// Shrinks every [data-fit] element's font until its text fits its box. Runs in the page.
export const FIT_SCRIPT = `
window.__fitText = () => {
  for (const el of document.querySelectorAll("[data-fit]")) {
    const min = Number(el.dataset.fitMin || 18);
    let size = parseFloat(getComputedStyle(el).fontSize);
    let guard = 200;
    // Display fonts draw past a tight line-height, which scrollHeight counts as
    // overflow; allow that much slack so headlines aren't shrunk for nothing.
    const tol = Number(el.dataset.fitTol || 0.22);
    const over = () => el.scrollHeight > el.clientHeight + Math.max(3, size * tol) || el.scrollWidth > el.clientWidth + 2;
    while (guard-- > 0 && size > min && over()) {
      size -= size > 40 ? 2 : 1;
      el.style.fontSize = size + "px";
    }
  }
};
`;

export async function openPage(html, size) {
  openPages += 1;
  let context = null;
  const file = path.join(paths.tmp, `${randomUUID()}.html`);
  let done = false;
  const cleanup = async () => {
    if (done) return;
    done = true;
    await context?.close().catch(() => {});
    rmSync(file, { force: true });
    await releasePage();
  };
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
    return { page: await loadPage(context, html, file), cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

async function loadPage(context, html, file) {
  const page = await context.newPage();
  mkdirSync(paths.tmp, { recursive: true });
  writeFileSync(file, html);
  await page.goto(pathToFileURL(file).href, { waitUntil: "load" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images].map((img) =>
        img.complete
          ? null
          : new Promise((r) => {
              img.addEventListener("load", r, { once: true });
              img.addEventListener("error", r, { once: true });
            }),
      ),
    );
  });
  await page.evaluate(() => window.__fitText && window.__fitText());
  return page;
}

// Renders HTML to an exact-pixel PNG (and optionally a JPEG twin: Instagram only takes JPEG).
export async function renderImage(html, { width, height, out, jpeg = false }) {
  const { page, cleanup } = await openPage(html, { width, height });
  try {
    mkdirSync(path.dirname(out), { recursive: true });
    await page.screenshot({ path: out, type: "png", clip: { x: 0, y: 0, width, height } });
    let jpegOut = null;
    if (jpeg) {
      jpegOut = out.replace(/\.png$/i, ".jpg");
      await page.screenshot({ path: jpegOut, type: "jpeg", quality: 93, clip: { x: 0, y: 0, width, height } });
    }
    const problems = await page.evaluate(() =>
      [...document.querySelectorAll("img")].filter((i) => !i.naturalWidth).map((i) => i.getAttribute("src")),
    );
    return { out, jpegOut, missingImages: problems };
  } finally {
    await cleanup();
  }
}
