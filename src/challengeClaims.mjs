// A challenge made by hand in the Challenges tab (no Content item): publishing it is still the
// owner's click and still happens once (insert-once claim in `claims`, released if it fails).
import { col } from "./db.mjs";
import { skillstar } from "./skillstar.mjs";

export async function publishChallengeOnce(challengeId, { by = "you" } = {}) {
  const claims = await col("claims");
  const _id = `publish-challenge:${challengeId}`;
  try {
    await claims.insertOne({ _id, at: new Date(), by });
  } catch (err) {
    if (err.code === 11000) throw new Error("This challenge has been published already (or is being published right now).");
    throw err;
  }
  try {
    return await skillstar.publishChallenge(challengeId);
  } catch (err) {
    await claims.deleteOne({ _id });
    throw err;
  }
}
