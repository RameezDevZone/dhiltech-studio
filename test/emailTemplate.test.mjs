// The Studio renders the backend's email layout with its own port; both must match the
// backend's golden files exactly. No database or network needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { REPO_ROOT } from "../src/config.mjs";
import { renderEmail } from "../src/emailTemplate.mjs";
import { setDefaultApp } from "../src/tenant.mjs";

setDefaultApp("skillstar");
const FIXTURES = path.join(REPO_ROOT, "apps", "skillstar", "email-fixtures");

describe("email layout", () => {
  it("matches the backend's golden files", () => {
    const c = JSON.parse(readFileSync(path.join(FIXTURES, "case.json"), "utf8"));
    const out = renderEmail({
      subject: c.subject,
      body: c.body,
      ctaLabel: c.cta_label,
      ctaUrl: c.cta_url,
      unsubscribeUrl: c.unsubscribe_url,
      year: c.year,
    });
    assert.equal(out.html, readFileSync(path.join(FIXTURES, "expected.html"), "utf8"));
    assert.equal(out.text, readFileSync(path.join(FIXTURES, "expected.txt"), "utf8"));
  });

  it("refuses a promotional email without an unsubscribe link", () => {
    assert.throws(() => renderEmail({ subject: "News", body: "Hi" }), /unsubscribe/);
    assert.ok(renderEmail({ subject: "Hi", body: "Hi", kind: "transactional" }).html.includes("SkillStarLogo.png"));
  });
});
