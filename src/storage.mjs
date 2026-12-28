// File storage. Every file the Studio makes or receives is written to the local
// library folder first (Chromium and ffmpeg need real files), then persist()
// copies it to S3 when the storage driver is "s3". ensureLocal() brings a file back
// into the local folder when it's only in S3 (a new machine, a cleared cache).
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";

import { absLibrary, settings } from "./config.mjs";
import { currentAppId } from "./tenant.mjs";

let s3 = null;
let s3Key = "";

async function client() {
  const st = settings.storage;
  const key = JSON.stringify([st.region, st.endpoint, st.accessKeyId, !!st.secretAccessKey]);
  if (!s3 || s3Key !== key) {
    const { S3Client } = await import("@aws-sdk/client-s3");
    s3 = new S3Client({
      region: st.region || "ap-southeast-2",
      ...(st.endpoint ? { endpoint: st.endpoint, forcePathStyle: true } : {}),
      ...(st.accessKeyId && st.secretAccessKey ? { credentials: { accessKeyId: st.accessKeyId, secretAccessKey: st.secretAccessKey } } : {}),
    });
    s3Key = key;
  }
  return s3;
}

const useS3 = () => settings.storage.driver === "s3";
// One folder per app in the bucket too.
const objectKey = (rel) => `${(settings.storage.prefix || "").replace(/^\/+/, "")}${currentAppId()}/${rel}`;

function bucketOrThrow() {
  if (!settings.storage.bucket) throw new Error("Storage is set to S3 but no bucket is configured (Settings → Storage).");
  return settings.storage.bucket;
}

const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".json": "application/json", ".md": "text/markdown", ".txt": "text/plain" };

export async function persist(rel) {
  if (!useS3()) return { driver: "local", rel };
  const abs = absLibrary(rel);
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  await (await client()).send(
    new PutObjectCommand({
      Bucket: bucketOrThrow(),
      Key: objectKey(rel),
      Body: createReadStream(abs),
      ContentLength: statSync(abs).size,
      ContentType: TYPES[path.extname(rel).toLowerCase()] || "application/octet-stream",
    }),
  );
  return { driver: "s3", rel };
}

export async function ensureLocal(rel) {
  const abs = absLibrary(rel);
  if (existsSync(abs)) return abs;
  if (!useS3()) throw new Error(`File not found: ${rel}`);
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const res = await (await client()).send(new GetObjectCommand({ Bucket: bucketOrThrow(), Key: objectKey(rel) }));
  mkdirSync(path.dirname(abs), { recursive: true });
  await pipeline(res.Body, createWriteStream(abs));
  return abs;
}

export async function removeStored(rel) {
  rmSync(absLibrary(rel), { force: true });
  if (!useS3()) return;
  const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  await (await client()).send(new DeleteObjectCommand({ Bucket: bucketOrThrow(), Key: objectKey(rel) })).catch(() => {});
}

// Settings → Storage → Test: write, read back, delete one small object.
export async function testStorage() {
  if (!useS3()) return { ok: true, driver: "local", message: `Files are kept in ${absLibrary(".")}` };
  const { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  const c = await client();
  const Key = objectKey(`_studio-test-${Date.now()}.txt`);
  await c.send(new PutObjectCommand({ Bucket: bucketOrThrow(), Key, Body: "ok", ContentType: "text/plain" }));
  const got = await c.send(new GetObjectCommand({ Bucket: settings.storage.bucket, Key }));
  const text = await got.Body.transformToString();
  await c.send(new DeleteObjectCommand({ Bucket: settings.storage.bucket, Key }));
  return { ok: text === "ok", driver: "s3", message: `Wrote, read and deleted s3://${settings.storage.bucket}/${Key}` };
}
