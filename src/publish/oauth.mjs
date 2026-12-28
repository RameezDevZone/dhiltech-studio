// OAuth helpers for the in-app Connect buttons (YouTube uses PKCE).
import { createHash, randomBytes } from "node:crypto";

export function pkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export const randomState = () => randomBytes(16).toString("hex");
