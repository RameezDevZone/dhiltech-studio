// npm test: the suite in parallel parts, each with its own databases, so it finishes sooner.
// A part is a list of describe() names; anything new runs in the last part ("everything else").
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RENDER = ["rendering", "editing a draft's files"];
const files = readdirSync(path.join(root, "test")).filter((f) => f.endsWith(".test.mjs")).map((f) => `test/${f}`);
const big = "test/studio.test.mjs";
const pattern = `/^(${RENDER.map(literal).join("|")})/`;
const parts = [
  { name: "skillstar-render", args: ["--test-name-pattern", pattern, big] },
  { name: "skillstar", args: ["--test-skip-pattern", pattern, big] },
  ...files.filter((f) => f !== big).map((f) => ({ name: path.basename(f, ".test.mjs"), args: [f] })),
];

const results = await Promise.all(
  parts.map(
    (p, i) =>
      new Promise((resolve) => {
        let out = "";
        const child = spawn(process.execPath, ["--test", "--test-force-exit", ...p.args], { cwd: root, env: { ...process.env, TEST_SHARD: `_${i}` } });
        child.stdout.on("data", (d) => (out += d));
        child.stderr.on("data", (d) => (out += d));
        child.on("close", (code) => resolve({ ...p, code, out }));
      }),
  ),
);
const count = (out, k) => Number(out.match(new RegExp(`^(?:ℹ|#) ${k} (\\d+)`, "m"))?.[1] || 0);
for (const r of results) {
  console.log(`${r.code ? "✖" : "✔"} ${r.name}: ${count(r.out, "pass")} passed, ${count(r.out, "fail")} failed, ${count(r.out, "skipped")} skipped`);
  if (r.code) console.log(r.out.slice(Math.max(0, r.out.search(/^✖ failing tests/m))));
}
process.exitCode = results.some((r) => r.code) ? 1 : 0;
