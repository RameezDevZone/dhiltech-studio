// 📲 Approved posts to the owner's own phones (owner's request 2026-11-20), so they can
// forward them to their WhatsApp Status in two taps.
//
// Official WhatsApp Cloud API only (Meta's test number or a dedicated one): 1:1 messages to
// the numbers in Settings → WhatsApp, who opted in by asking for it. It still can't post to
// Status or a Channel, and unofficial QR-linked APIs stay banned (risk of losing the number).
//
// WhatsApp's 24-hour rule: free-form messages (picture + caption) only reach someone who
// messaged the number in the last 24 hours. Outside it the send call still SUCCEEDS and the
// failure (131047) arrives later on the webhook. So: send free-form first; on 131047 the
// webhook sends the fallback template (same picture/reel as its header, the title as its one
// line: template words can't hold line breaks), when one is set. When that person writes back
// (any message), the window opens and the full post + caption follows automatically.
//
// Only names and the last 4 digits are stored with each message; the numbers themselves stay
// sealed in Settings. The AWS host sleeps: webhooks only reach it while it's awake (it is for
// a few minutes after each scheduled post), and events older than STALE_MS are only recorded.
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { settings } from "../config.mjs";
import { col } from "../db.mjs";
import { perApp } from "../tenant.mjs";
import { brand } from "../brand.mjs";

const graph = (p) => `https://graph.facebook.com/${settings.meta.graphVersion || "v23.0"}${p}`;
const CAPTION_MAX = 1024; // media captions; longer ones go as a text message after the file
const TEXT_MAX = 4096;
const LIMITS = { image: 5 * 1024 * 1024, video: 16 * 1024 * 1024 }; // Cloud API media limits
const WINDOW_CLOSED = 131047; // "Re-engagement message": outside the 24-hour window
const STALE_MS = 30 * 60_000; // a retried webhook older than this never triggers a send
const WINDOW_MS = 24 * 60 * 60_000;
const KEEP_DAYS = 60;

// "Me: +91 98765 43210, Wife: +91 91234 56789" (comma, semicolon or new line between).
export function parseRecipients(raw = "") {
  const list = [];
  for (const part of String(raw).split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(?:(.+?)\s*[:=]\s*)?(\+?[\d\s().-]+)$/.exec(part);
    const digits = m ? m[2].replace(/\D/g, "") : "";
    if (!m || digits.length < 8 || digits.length > 15) throw new Error(`Settings → WhatsApp → Send to: "${part.replace(/\d(?=\d{4})/g, "•")}" isn't a phone number with its country code (like Me: +91 98765 43210).`);
    const name = (m[1] || `…${digits.slice(-4)}`).trim().slice(0, 40);
    if (list.some((r) => r.to === digits)) continue;
    list.push({ name, to: digits, last4: digits.slice(-4) });
  }
  return list;
}

export function phonesConfigured() {
  const w = settings.whatsapp || {};
  return !!(w.phoneNumberId && w.token && w.recipients);
}

export function phonesStatus() {
  const w = settings.whatsapp || {};
  let recipients = [];
  let problem = null;
  try {
    recipients = parseRecipients(w.recipients || "");
  } catch (e) {
    problem = e.message;
  }
  return {
    connected: phonesConfigured() && !problem && recipients.length > 0,
    to: recipients.map((r) => `${r.name} (…${r.last4})`),
    fallback: { image: w.templateImage || null, video: w.templateVideo || null },
    webhook: !!(w.verifyToken && appSecret()),
    problem,
  };
}

const appSecret = () => settings.whatsapp?.appSecret || settings.meta?.appSecret || "";

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${settings.whatsapp.token}`, ...(init.headers || {}) } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    const err = new Error(`WhatsApp: ${e.error_data?.details || e.message || res.status}${e.code ? ` (code ${e.code})` : ""}`);
    err.code = e.code;
    throw err;
  }
  return json;
}

const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4" };

async function uploadMedia(file) {
  const type = MIME[path.extname(file).toLowerCase()];
  if (!type) throw new Error(`WhatsApp can't take ${path.basename(file)} (JPEG, PNG or MP4 only).`);
  const kind = type.startsWith("video") ? "video" : "image";
  const size = statSync(file).size;
  if (size > LIMITS[kind]) throw new Error(`${path.basename(file)} is ${(size / 1048576).toFixed(1)} MB: WhatsApp takes ${kind === "video" ? "videos up to 16" : "pictures up to 5"} MB. Use 💬 Share instead.`);
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", type);
  form.set("file", new Blob([readFileSync(file)], { type }), path.basename(file));
  const { id } = await call(graph(`/${settings.whatsapp.phoneNumberId}/media`), { method: "POST", body: form });
  return { mediaId: id, kind };
}

async function sendMessage(to, payload) {
  const r = await call(graph(`/${settings.whatsapp.phoneNumberId}/messages`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
  });
  return r.messages?.[0]?.id;
}

// Order of messages to one person (several can share a millisecond).
let counter = 0;
const seq = () => Date.now() * 1000 + (counter++ % 1000);

const indexed = perApp(() => false);
async function messages() {
  const c = await col("whatsapp_messages");
  if (!indexed.value) {
    indexed.value = true;
    await Promise.all([c.createIndex({ postId: 1 }), c.createIndex({ last4: 1, sentAt: -1 }), c.createIndex({ sentAt: 1 }, { expireAfterSeconds: KEEP_DAYS * 86400 })]).catch(() => (indexed.value = false));
  }
  return c;
}

// The post + caption as free-form messages (file with caption, or file then text when long).
async function sendFull(r, { mediaId, kind, caption }) {
  const fits = caption && caption.length <= CAPTION_MAX;
  const id = await sendMessage(r.to, { type: kind, [kind]: { id: mediaId, ...(fits ? { caption } : {}) } });
  let textId = null;
  if (caption && !fits) textId = await sendMessage(r.to, { type: "text", text: { body: caption.slice(0, TEXT_MAX), preview_url: false } });
  return { id, textId };
}

/**
 * Sends one approved post (its 9:16 file + WhatsApp caption) to every number in Settings.
 * Throws only when nobody could be sent to; per-person errors are in `phones`.
 */
export async function sendToPhones({ postId, title, file, caption, log = () => {} }) {
  if (!phonesConfigured()) throw new Error("Set up Settings → WhatsApp (sender id, access token and the numbers to send to) first.");
  const recipients = parseRecipients(settings.whatsapp.recipients);
  if (!recipients.length) throw new Error("Settings → WhatsApp → Send to has no numbers.");
  const media = await uploadMedia(file);
  const c = await messages();
  const phones = [];
  for (const r of recipients) {
    const at = new Date();
    try {
      const { id, textId } = await sendFull(r, { ...media, caption });
      await c.insertOne({ _id: id, postId, kind: "full", textId, name: r.name, last4: r.last4, mediaId: media.mediaId, mediaType: media.kind, title, caption, status: "sent", sentAt: at, seq: seq(), updatedAt: at });
      phones.push({ name: r.name, status: "sent" });
      log(`  📲 sent to ${r.name}`);
    } catch (err) {
      phones.push({ name: r.name, status: "failed", error: err.message });
      log(`  ✗ ${r.name}: ${err.message}`);
    }
  }
  await refreshPostPhones(postId);
  if (!phones.some((p) => p.status === "sent")) throw new Error(phones.map((p) => `${p.name}: ${p.error}`).join("; "));
  return { phones };
}

// One line per person on the post (post.phoneDelivery), newest message per person wins.
// Kept outside post.results so a webhook landing mid-publish isn't overwritten by recordResults.
export async function refreshPostPhones(postId) {
  const list = await (await messages()).find({ postId }).sort({ seq: 1, sentAt: 1 }).toArray();
  const byName = new Map();
  for (const m of list) byName.set(m.name, { name: m.name, kind: m.kind, status: m.status, at: m.updatedAt, ...(m.error ? { error: m.error } : {}) });
  await (await col("posts")).updateOne({ _id: postId }, { $set: { phoneDelivery: [...byName.values()] } });
}

// ── Webhook (GET = Meta's one-time check, POST = message statuses + replies) ──

export function verifyChallenge(query) {
  const token = settings.whatsapp?.verifyToken || "";
  if (query.get("hub.mode") === "subscribe" && token && safeEqual(query.get("hub.verify_token") || "", token)) return query.get("hub.challenge") || "";
  return null;
}

export function validSignature(raw, header = "") {
  const secret = appSecret();
  if (!secret || !header.startsWith("sha256=")) return false;
  const want = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  return safeEqual(header, want);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

const oneLine = (s) => String(s || brand.name).replace(/\s+/g, " ").trim().slice(0, 60);

export async function handleWebhook(payload, { now = Date.now(), log = () => {} } = {}) {
  const c = await messages();
  const touched = new Set();
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      if (v.metadata?.phone_number_id && settings.whatsapp?.phoneNumberId && v.metadata.phone_number_id !== settings.whatsapp.phoneNumberId) continue;
      for (const s of v.statuses || []) {
        const msg = await c.findOne({ _id: s.id });
        if (!msg) continue;
        const err = s.errors?.[0];
        const rank = { sent: 0, delivered: 1, read: 2, failed: 3 };
        // Statuses can arrive out of order: never move back from read to delivered.
        if (s.status !== "failed" && (rank[s.status] ?? -1) <= (rank[msg.status] ?? -1)) continue;
        await c.updateOne({ _id: s.id }, { $set: { status: s.status, updatedAt: new Date(), ...(err ? { error: err.error_data?.details || err.title || err.message, errorCode: err.code } : {}) } });
        touched.add(msg.postId);
        const fresh = now - Number(s.timestamp || 0) * 1000 < STALE_MS;
        if (s.status === "failed" && err?.code === WINDOW_CLOSED && msg.kind === "full" && fresh) await fallback(c, msg, log);
      }
      for (const m of v.messages || []) {
        // A reply from one of our numbers opens their 24-hour window: send what they missed.
        if (now - Number(m.timestamp || 0) * 1000 >= STALE_MS) continue;
        const r = recipientFor(m.from);
        if (!r) continue;
        for (const postId of await resendMissed(c, r, now, log)) touched.add(postId);
      }
    }
  }
  for (const postId of touched) await refreshPostPhones(postId);
  return { posts: [...touched] };
}

function recipientFor(from) {
  try {
    return parseRecipients(settings.whatsapp?.recipients || "").find((r) => r.to === String(from).replace(/\D/g, "")) || null;
  } catch {
    return null;
  }
}

// Outside the window: the template, with the same file as its header. Once per message.
async function fallback(c, msg, log) {
  const template = msg.mediaType === "video" ? settings.whatsapp.templateVideo : settings.whatsapp.templateImage;
  const r = parseRecipients(settings.whatsapp.recipients || "").find((x) => x.name === msg.name && x.last4 === msg.last4);
  if (!template || !r) {
    await c.updateOne({ _id: msg._id }, { $set: { error: `${r ? "" : "This number is no longer in Settings. "}Outside WhatsApp's 24-hour window: send any message to the sender number and the post follows${template ? "" : " (or set a fallback template in Settings → WhatsApp)"}.` } });
    return;
  }
  const claim = await c.findOneAndUpdate({ _id: msg._id, fallbackId: { $exists: false } }, { $set: { fallbackId: "pending" } });
  if (!claim) return;
  try {
    const id = await sendMessage(r.to, {
      type: "template",
      template: {
        name: template,
        language: { code: settings.whatsapp.templateLang || "en" },
        components: [
          { type: "header", parameters: [{ type: msg.mediaType, [msg.mediaType]: { id: msg.mediaId } }] },
          { type: "body", parameters: [{ type: "text", text: oneLine(msg.title) }] },
        ],
      },
    });
    const at = new Date();
    await c.updateOne({ _id: msg._id }, { $set: { fallbackId: id } });
    await c.insertOne({ _id: id, postId: msg.postId, kind: "template", of: msg._id, name: msg.name, last4: msg.last4, mediaId: msg.mediaId, mediaType: msg.mediaType, title: msg.title, caption: msg.caption, status: "sent", sentAt: at, seq: seq(), updatedAt: at });
    log(`📲 ${msg.name} was outside the 24-hour window: sent the "${template}" template`);
  } catch (err) {
    await c.updateOne({ _id: msg._id }, { $set: { fallbackId: null, error: `Fallback template failed: ${err.message}` } });
  }
}

// Full posts that didn't reach this person (window closed) in the last day, sent again now.
async function resendMissed(c, r, now, log) {
  const since = new Date(now - WINDOW_MS);
  const missed = await c.find({ last4: r.last4, name: r.name, kind: "full", errorCode: WINDOW_CLOSED, sentAt: { $gte: since }, resentId: { $exists: false } }).toArray();
  const done = [];
  for (const msg of missed) {
    const claim = await c.findOneAndUpdate({ _id: msg._id, resentId: { $exists: false } }, { $set: { resentId: "pending" } });
    if (!claim) continue;
    try {
      const { id, textId } = await sendFull(r, { mediaId: msg.mediaId, kind: msg.mediaType, caption: msg.caption });
      const at = new Date();
      await c.updateOne({ _id: msg._id }, { $set: { resentId: id } });
      await c.insertOne({ _id: id, postId: msg.postId, kind: "full", resend: true, textId, name: msg.name, last4: msg.last4, mediaId: msg.mediaId, mediaType: msg.mediaType, title: msg.title, caption: msg.caption, status: "sent", sentAt: at, seq: seq(), updatedAt: at });
      log(`📲 ${r.name} wrote back: sent "${msg.title}" with its caption`);
      done.push(msg.postId);
    } catch (err) {
      await c.updateOne({ _id: msg._id }, { $unset: { resentId: "" }, $set: { error: `Resend failed: ${err.message}` } });
    }
  }
  return done;
}
