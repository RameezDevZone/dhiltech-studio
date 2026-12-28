// Family photos for promotions: the owner and their own children, consent
// recorded per person (MongoDB `people`). Uploads are re-encoded with every bit
// of metadata dropped (phone photos carry GPS location), first in the browser and
// again here, then kept in storage like any asset.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { brand } from "./brand.mjs";
import { paths, relLibrary } from "./config.mjs";
import { col } from "./db.mjs";
import { CARTOON_PROMPT, makeCartoon } from "./imagegen.mjs";
import { addAsset, removeAsset } from "./library.mjs";
import { ensureLocal, removeStored } from "./storage.mjs";

export { CARTOON_PROMPT };

// The words the person agreed to are kept with their record, so they name the app.
export const consentTexts = () => ({
  child:
    `I am this child's parent or legal guardian. I agree that ${brand.name} may use these photos, cartoon versions of them and the first name I gave in its own promotions (posters, videos, social media). I can withdraw this at any time by deleting the photos here.`,
  parent:
    `These are photos of me. I agree that ${brand.name} may use them, cartoon versions of them (including in videos with my voice or a labelled AI voice) and my first name in its own promotions. I can withdraw this at any time by deleting the photos here.`,
});

const people = () => col("people");
const out = (d) => (d ? (({ _id, ...rest }) => ({ id: _id, ...rest }))(d) : d);

const slug = (name) =>
  String(name || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || randomUUID().slice(0, 6);

export async function listPeople() {
  return (await (await people()).find({}).sort({ createdAt: 1 }).toArray()).map(out);
}

export async function getPerson(idOrName) {
  const key = slug(idOrName);
  const list = await listPeople();
  const p = list.find((x) => x.id === idOrName || x.id === key || slug(x.name) === key);
  if (!p) throw new Error(`No one called "${idOrName}" in Family photos. Add them on the review page (Family photos tab) first.`);
  return p;
}

export async function addPerson({ name, role = "child", consent, consentBy = "owner" }) {
  if (!name?.trim()) throw new Error("A first name is needed.");
  if (consent !== true) throw new Error("Tick the consent first.");
  const r = ["child", "parent"].includes(role) ? role : "child";
  const doc = { _id: slug(name), name: name.trim(), role: r, consent: { by: consentBy, at: new Date().toISOString(), text: consentTexts()[r] }, photos: [], createdAt: new Date().toISOString() };
  try {
    await (await people()).insertOne(doc);
  } catch (err) {
    if (err.code === 11000) throw new Error(`${name} is already added.`);
    throw err;
  }
  return out(doc);
}

export async function removePerson(id) {
  const p = await getPerson(id);
  for (const ph of p.photos) {
    await removeStored(ph.file);
    await removeAsset(ph.file);
  }
  rmSync(path.join(paths.people, p.id), { recursive: true, force: true });
  await (await people()).deleteOne({ _id: p.id });
  return { removed: p.id };
}

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.FFMPEG_PATH || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg: ${err.slice(-300)}`))));
  });
}

function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "webp";
  return null;
}

// Stores an image for a person: verifies it really is an image, re-encodes it
// with all metadata removed, caps the size. kind: photo | cartoon.
export async function addPhoto(personId, { buffer, kind = "photo", source = "upload", focus } = {}) {
  const person = await getPerson(personId);
  if (!buffer?.length) throw new Error("Empty file.");
  if (buffer.length > 25 * 1024 * 1024) throw new Error("That image is over 25 MB.");
  const type = sniff(buffer);
  if (!type) throw new Error("Only JPEG, PNG or WebP images.");
  const dir = path.join(paths.people, person.id);
  mkdirSync(dir, { recursive: true });
  mkdirSync(paths.tmp, { recursive: true });
  const id = randomUUID().slice(0, 12);
  const raw = path.join(paths.tmp, `${id}.${type}`);
  writeFileSync(raw, buffer);
  // Cartoons keep transparency (PNG); photos become JPEG. -map_metadata -1 drops EXIF/GPS.
  const transparent = kind === "cartoon" && type !== "jpg";
  const abs = path.join(dir, `${kind}-${id}.${transparent ? "png" : "jpg"}`);
  try {
    await ffmpeg(["-i", raw, "-map_metadata", "-1", "-vf", "scale='min(2000,iw)':-2", ...(transparent ? [] : ["-q:v", "3"]), abs]);
  } finally {
    rmSync(raw, { force: true });
  }
  const file = relLibrary(abs);
  await addAsset(file, { source: "people", scene: person.id, title: `${person.name} (${kind})`, extra: { person: person.id, kind } });
  const photo = { id, file, kind, source, transparent, focus: focus || { x: 50, y: 35 }, createdAt: new Date().toISOString() };
  await (await people()).updateOne({ _id: person.id }, { $push: { photos: photo } });
  return { person: person.id, photo };
}

export async function updatePhoto(personId, photoId, { focus }) {
  const x = Math.max(0, Math.min(100, Number(focus?.x)));
  const y = Math.max(0, Math.min(100, Number(focus?.y)));
  const r = await (await people()).updateOne({ _id: personId, "photos.id": photoId }, { $set: { "photos.$.focus": { x, y } } });
  if (!r.matchedCount) throw new Error("Photo not found.");
  return { focus: { x, y } };
}

export async function removePhoto(personId, photoId) {
  const p = await getPerson(personId);
  const photo = p.photos.find((x) => x.id === photoId);
  if (!photo) throw new Error("Photo not found.");
  await removeStored(photo.file);
  await removeAsset(photo.file);
  await (await people()).updateOne({ _id: p.id }, { $pull: { photos: { id: photoId } } });
  return { removed: photoId };
}

// Picks the picture to draw: the newest of the wanted style (falls back to the other).
export async function photoFor(personRef, style = "cartoon") {
  const person = await getPerson(personRef);
  const want = style === "photo" ? "photo" : "cartoon";
  const photo = person.photos.filter((p) => p.kind === want).at(-1) || person.photos.filter((p) => p.kind !== want).at(-1);
  if (!photo) throw new Error(`${person.name} has no photos yet. Upload one in the Family photos tab.`);
  return { person, photo, abs: await ensureLocal(photo.file) };
}

export async function cartoonify(personId, photoId) {
  const person = await getPerson(personId);
  const photo = photoId ? person.photos.find((x) => x.id === photoId) : person.photos.filter((x) => x.kind === "photo").at(-1);
  if (!photo) throw new Error("Upload a photo first.");
  const made = await makeCartoon(readFileSync(await ensureLocal(photo.file)));
  if (!made) {
    return {
      manual: true,
      message: "No picture AI is set up (Settings → AI: pictures), so do this in ChatGPT: attach the photo, paste the prompt, download the PNG, then upload it here as a Cartoon.",
      prompt: CARTOON_PROMPT,
      photo: photo.file,
    };
  }
  return addPhoto(person.id, { buffer: made.buffer, kind: "cartoon", source: made.source });
}

export async function peopleSummary() {
  return (await listPeople()).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    consentAt: p.consent?.at,
    photos: p.photos.filter((x) => x.kind === "photo").length,
    cartoons: p.photos.filter((x) => x.kind === "cartoon").length,
  }));
}
