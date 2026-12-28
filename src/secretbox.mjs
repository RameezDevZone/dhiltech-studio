// AES-256-GCM for secrets stored in MongoDB (API keys, social sign-ins, passwords).
// The key is STUDIO_SECRET_KEY from .env only; lose it and stored secrets must be
// entered again (the Settings page says so). Rotating it means re-entering them.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { bootstrap } from "./config.mjs";

function key() {
  if (!bootstrap.secretKey) {
    throw new Error("STUDIO_SECRET_KEY is missing from .env. Run `npm run setup` (it creates one) and restart.");
  }
  return createHash("sha256").update(bootstrap.secretKey).digest();
}

export function seal(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

export function open(sealed) {
  const [v, iv, tag, data] = String(sealed).split(".");
  if (v !== "v1") throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export const newSecretKey = () => randomBytes(32).toString("base64url");
