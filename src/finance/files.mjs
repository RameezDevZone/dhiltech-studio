// Zip in and out (a store's report, the pack for one filing period), CSV in and out. No packages.
import { crc32, inflateRawSync } from "node:zlib";

const MAX = 50 * 1048576;
/** The files in a zip, sizes checked so a small file can't unpack into gigabytes. */
export function unzip(buf) {
  try {
    return entries(buf);
  } catch (e) {
    if (e instanceof RangeError || e.code?.startsWith?.("Z_")) throw new Error("The zip file is damaged.");
    throw e;
  }
}
function entries(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("That isn't a zip file.");
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  let total = 0;
  for (let i = 0; i < buf.readUInt16LE(end + 10); i += 1) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("The zip file is damaged.");
    const [method, packed, size, n, x, c, local] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt32LE(at + 24), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)];
    total += size;
    if (total > MAX) throw new Error("The zip file is too big.");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + packed);
    if (method !== 0 && method !== 8) throw new Error("This kind of zip isn't supported.");
    out.push({ name: buf.toString("utf8", at + 46, at + 46 + n), data: method ? inflateRawSync(data, { maxOutputLength: Math.max(1, size) }) : data });
    at += 46 + n + x + c;
  }
  return out;
}
/** A plain (uncompressed) zip. files: [{ name, data }] */
export function zip(files) {
  const body = [];
  const list = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const data = Buffer.from(f.data);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x0800, 2); // names are UTF-8
    head.writeUInt16LE(0x21, 8); // 1 January 1980: no clock in the file
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(name.length, 22);
    body.push(Buffer.from("PK\x03\x04", "latin1"), head, name, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    list.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), head, tail, name);
    at += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, dir, end]);
}

// A cell that starts like a formula is written as text: a supplier's name must not run in Excel.
const cell = (v) => {
  let s = String(v ?? "");
  if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-\d+(\.\d+)?$/.test(s))) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const csv = (rows) => `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
export function parseCsv(text) {
  const rows = [[]];
  let v = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') v += c;
      else if (s[i + 1] === '"') (v += '"', (i += 1));
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") {
      rows.at(-1).push(v.replace(/\r$/, ""));
      v = "";
      if (c === "\n") rows.push([]);
    } else v += c;
  }
  rows.at(-1).push(v.replace(/\r$/, ""));
  const [head, ...rest] = rows.filter((r) => r.length > 1);
  return (rest || []).map((r) => Object.fromEntries((head || []).map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}
/** Play's reports are UTF-16 or UTF-8 depending on the kind. */
export const decode = (b) => (b[0] === 0xff && b[1] === 0xfe ? b.subarray(2).toString("utf16le") : b.toString("utf8"));
