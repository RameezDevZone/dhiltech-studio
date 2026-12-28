// Turns { person: "raba", style: "cartoon" | "photo", photo?: id } references into
// what templates draw (local file URL, transparency, face focus, first name).
import { assetUrl } from "./brand.mjs";
import { getPerson, photoFor } from "./people.mjs";
import { ensureLocal } from "./storage.mjs";

export async function resolvePeople(refs) {
  const list = (Array.isArray(refs) ? refs : [refs]).filter(Boolean).slice(0, 2);
  const outList = [];
  for (const ref of list) {
    const r = typeof ref === "string" ? { person: ref } : ref;
    let person;
    let photo;
    let abs;
    if (r.photo) {
      person = await getPerson(r.person);
      photo = person.photos.find((x) => x.id === r.photo);
      if (!photo) throw new Error(`${person.name} has no photo ${r.photo}.`);
      abs = await ensureLocal(photo.file);
    } else {
      ({ person, photo, abs } = await photoFor(r.person, r.style || "cartoon"));
    }
    outList.push({ name: person.name, role: person.role, kind: photo.kind, transparent: !!photo.transparent, focus: photo.focus, url: assetUrl(abs), file: photo.file });
  }
  return outList;
}
