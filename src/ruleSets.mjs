// Copy rules by kind of app. An app's profile picks its sets (copyRules.sets) and adds its own
// competitors and blocked words; the rules every app shares are in rules.mjs. Sets can be combined.
const rule = (id, re, message, level = "error") => ({ id, re, message, level });

export const RULE_SETS = {
  "kids-learning": { label: "Learning app for children (exams, parents, credits)", rules: [
    // Competitors' brands (Google/Meta restrict trademark use) and exams with nothing to prepare for.
    rule("competitor", /\b(tallentex|anthe|allen|aakash|byju'?s|vedantu|physics\s*wallah|unacademy)\b/i, "Names a competing coaching brand. Keep competitors out of promotions (ad-copy.md)."),
    rule("dead-exam", /\b(kvpy|ntse|yasasvi|geo\s*genius)\b/i, "Names an exam SkillStar doesn't advertise (KVPY scrapped, NTSE on hold, YASASVI has no test, Geo Genius left out)."),
    // School curriculum is live since December 2026 (Classes 1-12; Kerala is the only state board).
    rule("curriculum", /\b(cbse|icse|state\s+syllabus)\b[^.!?\n]*\b(coming|arriving)\s+soon\b|\bcoming\s+soon\b[^.!?\n]*\b(cbse|icse|state\s+syllabus)\b/i, "The school curriculum is live now: don't call it \"coming soon\".", "warning"),
    rule("results-ml", /(ഉറപ്പ്|ഗ്യാരണ്ടി|റാങ്ക്\s*ഉറപ്പ|ഫുൾ\s*മാർക്ക്|100\s*%\s*വിജയ)/, "Malayalam wording promises results (ഉറപ്പ് / ഗ്യാരണ്ടി / റാങ്ക്)."),
    // Implying a partnership with exam organisers.
    rule("official", /\b(official|authori[sz]ed|endorsed\s+by|in\s+partnership\s+with|recogni[sz]ed\s+by\s+(sof|cbse|scert))\b/i, "Implies an official link with exam organisers. SkillStar is independent."),
    rule("official-ml", /(ഔദ്യോഗിക|അംഗീകൃത)/, "Malayalam wording implies an official link (ഔദ്യോഗിക / അംഗീകൃത)."),
    // "Free" must mean joining is free.
    rule("free", /\b(100\s*%\s*free|completely\s+free|totally\s+free|free\s+forever|everything\s+(is\s+)?free|all\s+(content\s+)?free)\b/i, "Only joining is free (with welcome credits). Don't say everything is free."),
    rule("free-ml", /(പൂർണ്ണമായും\s*സൗജന്യ|എല്ലാം\s*സൗജന്യ)/, "Malayalam: only joining is free, not everything."),
    // Brand spelling: Baba is written ബബ in Malayalam, never ബാബ (owner's rule 2026-10-18).
    rule("baba-ml", /ബാബ/, "Baba is written ബബ in Malayalam (ബബയോടൊപ്പം, ബബയോട്), never ബാബ."),
    // Credits are never shown as rupees (owner's rule 2026-10-17).
    rule("credit-rupees", /(₹|rs\.?|inr|rupees?)\s*\d+\s*(per|\/|a)\s*credit|credits?\s*(worth|=|equals?)\s*(₹|rs|inr)|1\s*credit\s*=\s*₹/i, "Credits are never given a rupee value in marketing."),
    // Talk to parents, not children (DPDP s.9(3)).
    rule("child-directed", /\b(hey\s+kids|kids,?\s+ask\s+your|children,?\s+ask\s+your|download\s+now,?\s+kids|tell\s+your\s+(mum|mom|dad|parents))\b/i, "Addresses children directly. Promotions talk to parents."),
  ] },
  "virtual-currency": { label: "Game with virtual money (never real money, never gambling)", rules: [
    rule("real-money", /\b(win|earn|make|get|withdraw|redeem)\b[^.!?\n]{0,30}\b(money|cash|rupees?|dollars?|paytm|upi)\b|\b(real[\s-]money|cash\s*out|cash\s+(prizes?|games?|rewards?)|money\s+games?|withdraw(al|als)?\s+(your|my|the)?\s*(winnings?|gold|cowries|balance)|payouts?)\b|(₹|\brs\.?|\binr|\$)\s*\d/i, "Sounds like players can win real money. The game's money has no cash value, and both stores would object."),
    rule("gambling", /\b(bet(s|ting)?|gambl\w*|casino|jackpots?|wager\w*|stakes?|satta)\b/i, "Gambling words. This is a family game, not betting."),
    rule("earn", /\bearn(s|ed|ing)?\b/i, "“Earn” reads like money. Say “collect” or “get”, and never use it in a store name, icon, short description or picture.", "warning"),
  ] },
  health: { label: "Health or wellbeing app", rules: [
    rule("medical-claim", /\b(cures?|heals?|treats?|diagnos\w+|clinically\s+proven|doctor[\s-]recommended|guaranteed\s+(weight|results?))\b/i, "Medical claim. Only say this with evidence, and never promise a health result."),
  ] },
  finance: { label: "Money or investing app", rules: [
    rule("returns", /\b(guaranteed|assured|risk[\s-]free|sure)\s+(returns?|profits?|income)\b|\bdouble\s+your\s+money\b/i, "Promises returns. Financial adverts can't."),
  ] },
};
