// 🤝 Partners (owner's request 2026-11-23: "reach an existing relevant audience"): teachers, tuition
// centres, schools and small parenting pages to co-post a puzzle or a worksheet with (an Instagram
// collab: the post's `collaborators`). Only public business details: a name, the platform, the
// public handle, a kind, where the conversation is, and notes. No phone numbers or emails: the owner
// writes to partners themselves (socialPlan.PARTNER_PITCH is a first message to start from).
import { randomUUID } from "node:crypto";

import { col } from "./db.mjs";

export const PARTNER_KINDS = ["teacher", "tuition", "school", "parenting", "other"];
export const PARTNER_STATUSES = ["idea", "contacted", "agreed", "posted", "declined"];
const PLATFORMS = ["instagram", "facebook", "youtube", "whatsapp", "other"];
const out = (d) => (d ? (({ _id, ...rest }) => ({ id: _id, ...rest }))(d) : d);

function clean(input, { partial = false } = {}) {
  const p = {};
  if (!partial || "name" in input) {
    p.name = String(input.name || "").trim().slice(0, 80);
    if (!p.name) throw new Error("Give the partner a name.");
  }
  if (!partial || "platform" in input) {
    p.platform = PLATFORMS.includes(input.platform) ? input.platform : "instagram";
  }
  if (!partial || "handle" in input) {
    p.handle = String(input.handle || "").trim().replace(/^@/, "").slice(0, 60);
    if (p.handle && /\s|@.*\.|\d{7,}/.test(p.handle)) throw new Error("The handle is the public account name (e.g. maths.with.anu), never an email or a phone number.");
  }
  if (!partial || "kind" in input) p.kind = PARTNER_KINDS.includes(input.kind) ? input.kind : "other";
  if (!partial || "status" in input) p.status = PARTNER_STATUSES.includes(input.status) ? input.status : "idea";
  if (!partial || "notes" in input) p.notes = String(input.notes || "").trim().slice(0, 500);
  return p;
}

export async function listPartners() {
  return (await (await col("partners")).find({}).sort({ status: 1, updatedAt: -1 }).toArray()).map(out);
}

export async function savePartner(input) {
  const c = await col("partners");
  const now = new Date();
  if (input.id) {
    const r = await c.findOneAndUpdate({ _id: input.id }, { $set: { ...clean(input, { partial: true }), updatedAt: now } }, { returnDocument: "after" });
    if (!r) throw new Error(`No partner ${input.id}.`);
    return out(r);
  }
  const doc = { _id: `pt-${randomUUID().slice(0, 8)}`, ...clean(input), createdAt: now, updatedAt: now };
  await c.insertOne(doc);
  return out(doc);
}

export async function removePartner(id) {
  const r = await (await col("partners")).deleteOne({ _id: id });
  if (!r.deletedCount) throw new Error(`No partner ${id}.`);
  return { removed: id };
}

/** Instagram handles of partners who agreed: the post drawer's collab picker. */
export async function collabHandles() {
  return (await listPartners()).filter((p) => p.platform === "instagram" && p.handle && ["agreed", "posted"].includes(p.status)).map((p) => ({ handle: p.handle.toLowerCase(), name: p.name }));
}
