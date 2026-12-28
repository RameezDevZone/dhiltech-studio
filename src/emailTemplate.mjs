// SkillStar's one email layout, shared with the backend: this renders the backend's own
// files (skillstar-backend/app/templates/email/layout.html + .txt) and is a line-for-line
// port of skillstar-backend/app/services/email_template.py. Both must produce the golden
// files in skillstar-backend/tests/fixtures/email/ (test/emailTemplate.test.mjs), so a
// change to one renderer needs the same change to the other.
//
// The Studio doesn't send email yet. When it does (newsletters, campaigns), every email to
// families is promotional, so renderEmail() refuses one without an unsubscribe link
// (also put List-Unsubscribe + List-Unsubscribe-Post: List-Unsubscribe=One-Click headers on it).
import { readFileSync } from "node:fs";
import path from "node:path";

import { paths } from "./config.mjs";

export const DEFAULT_REASON = "You're getting this email because you have a SkillStar account.";
const PREHEADER_CHARS = 110;

const COMMENT = /\{\{![\s\S]*?\}\}\n?/g;
const TOKEN = /\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}|\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/g;
const URL_RE = /https?:\/\/[^\s<>"']+/g;
const TRAILING = ".,;:!?)";

// Python's html.escape(value) (quote=True) and html.escape(value, quote=False).
const escapeHtml = (value, quote = true) => {
  let out = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (quote) out = out.replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
  return out;
};

export function render(template, values, { escape = true } = {}) {
  return template.replace(COMMENT, "").replace(TOKEN, (_match, section, inner, raw, name) => {
    if (section) return values[section] ? render(inner, values, { escape }) : "";
    if (raw) return values[raw] || "";
    const value = values[name] || "";
    return escape ? escapeHtml(value) : value;
  });
}

function link(url) {
  let tail = "";
  while (url && TRAILING.includes(url.at(-1))) {
    tail = url.at(-1) + tail;
    url = url.slice(0, -1);
  }
  return `<a href="${url}" style="color:#4F46E5;">${url}</a>${tail}`;
}

/** Plain text -> paragraphs: escaped, blank lines split paragraphs, newlines -> <br>, links linked. */
export function bodyToHtml(text) {
  const paragraphs = (text || "")
    .trim()
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paragraphs
    .map((p) => `<p style="margin:0 0 16px;">${escapeHtml(p, false).replace(URL_RE, link).replaceAll("\n", "<br>")}</p>`)
    .join("");
}

export function preheaderFor(text) {
  const flat = (text || "").split(/\s+/).filter(Boolean).join(" ");
  const chars = Array.from(flat); // code points, like Python's len()
  return chars.length <= PREHEADER_CHARS ? flat : chars.slice(0, PREHEADER_CHARS - 1).join("").trimEnd() + "…";
}

/**
 * One email in SkillStar's layout: { subject, html, text }. `body` is plain text (escaped
 * here). `kind` defaults to "promotional", which needs `unsubscribeUrl`; pass
 * kind: "transactional" only for an email a person directly asked for.
 */
export function renderEmail({
  subject,
  body,
  heading,
  ctaLabel,
  ctaUrl,
  preheader,
  reason,
  unsubscribeUrl,
  kind = "promotional",
  year,
}) {
  if (kind === "promotional" && !unsubscribeUrl) {
    throw new Error("A promotional email needs an unsubscribe link (unsubscribeUrl).");
  }
  const values = {
    subject,
    heading: heading ?? subject,
    content_html: bodyToHtml(body),
    content_text: (body || "").trim(),
    cta_label: ctaUrl ? ctaLabel || "Open SkillStar" : "",
    cta_url: ctaUrl || "",
    preheader: preheader ?? preheaderFor(body),
    reason: reason ?? DEFAULT_REASON,
    unsubscribe_url: unsubscribeUrl || "",
    year: String(year || new Date().getUTCFullYear()),
  };
  const read = (name) => readFileSync(path.join(paths.emailTemplates, name), "utf8");
  const html = render(read("layout.html"), values);
  const text = render(read("layout.txt"), values, { escape: false }).replace(/\n{3,}/g, "\n\n").trim() + "\n";
  return { subject, html, text };
}
