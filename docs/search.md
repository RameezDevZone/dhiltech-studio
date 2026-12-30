# Search engines and AI answers

Written for SkillStar; every app with a website gets the same tab for its own site. The page audit,
structured data and llms.txt tools are in the **🛠 SEO tools** tab (README).

## Search (search engines and AI answers)

The **🔎 Search** tab shows how skillstar.in does in search engines and AI answers, in five views:
**✅ To do** (the biggest gaps first, each with its fix and a button where the Studio can act),
**📄 Pages** (every page: can it be indexed, SEO score, which engines haven't heard of it, Google's
verdict; tick pages to **📣 send them to the engines** or **🔍 check them in Google** now),
**📈 Search data** (Google and Bing), **🩺 Health** (SEO issues by page count, AI crawlers allowed by
robots.txt, llms.txt, structured data) and **✨ AI visibility**. **🗺 Resubmit sitemap** sends the
sitemap to Google and Bing. Once a day (Settings → Search, default 06:30, after the website's 02:00
rebuild; the AWS host wakes itself for it) the Studio:

1. reads https://skillstar.in/sitemap.xml and notes new, changed and removed pages;
2. checks every page itself: answers 200, no `noindex`, canonical points to itself, robots.txt allows
   it, and its **SEO health** from the same HTML (title and description length, one H1, JSON-LD,
   social card, alt text, at least 250 words, speed, duplicate titles/descriptions; score out of 100),
   plus the site's **GEO health**: which search, answer and training crawlers robots.txt lets in
   (Googlebot, Bingbot, OAI-SearchBot, Claude-SearchBot, PerplexityBot, GPTBot…), and `/llms.txt`;
3. tells each **IndexNow** engine (Settings → IndexNow engines; default Bing, Yandex, Seznam, Yep)
   about new/changed/removed pages **separately**, remembering per page which engine has heard, so one
   engine refusing doesn't stop the others and it gets what it missed once it accepts again; with a
   **Bing Webmaster API key** it also submits to Bing directly (within Bing's daily quota) and reads
   Bing's searches, clicks and crawl issues;
4. with a Google key: resubmits the sitemap when it changed, asks Google how each page is indexed
   (URL Inspection, up to "Google page checks per run"), and reads 28 days of search data: clicks,
   impressions, top searches and pages, and *close to page one* (searches where a page sits at
   positions 5–20: good subjects for a post that links that page);
5. every 7 days (Settings → AI visibility), asks the chosen AI (Claude, ChatGPT, Gemini or all) each
   **target query** with live web search, and records whether the answer names SkillStar, cites
   skillstar.in, and which sites it cited instead. Only the query text is sent.

**✨ Make a post** (on an opportunity, a search, a gap or a query AI answers skip us for) adds an idea
post about that search on the next free day, linking its page, and, when Settings has an AI agent,
makes it into a **draft** right away. Nothing is approved or published.

Google decides what it indexes; there's no API that makes it (its Indexing API is only for job
posts and livestreams). This makes sure Google *can*, and shows what works. Claude reads the same
report with `search_report` (gaps, health, engines, Google/Bing data, AI visibility) and can act with
`run_search_check`, `search_notify`, `ai_visibility` and `search_idea`; the `/promo` skill uses
the report to pick exams and classes.

**IndexNow**: on by default. The key in Settings must match the file the website serves at
`https://skillstar.in/<key>.txt` (`skillstar-frontend/public/`); change both together. **Test search**
checks the file. If an engine answers `403 UserForbiddedToAccessSite` (Bing did on 2026-10-25 while
Yandex, Seznam and Yep accept the same file), it checked the key once, the check failed, and it now
refuses the key: verify the site in Bing Webmaster Tools and add its API key (below), or change the key.

**Google (once)**: in Google Cloud (the project the Play service account lives in is fine):
1. APIs & Services → enable **Google Search Console API**.
2. IAM & Admin → Service accounts → create one (e.g. `search-console`), no roles needed → Keys →
   Add key → JSON. Keep the file private.
3. Search Console → the `skillstar.in` property → Settings → Users and permissions → Add user: the
   service account's email, permission **Full** (resubmitting the sitemap needs it).
   "Email not found" for a new service account (happened 2026-12-29, for hours)? Let the account verify the
   domain itself: enable **Site Verification API**, ask it for a `DNS_TXT` token (`INET_DOMAIN`, scope
   `siteverification`), add that as one more TXT value next to the existing one, call `webResource.insert`,
   then `sites.add`. It becomes an owner of the property, and both TXT values must stay in DNS.
4. Studio Settings → Search: paste the whole JSON file into "Google service account key", tick
   "Daily search check", Save, **Test search**, then **Run check now** on the Search tab.

**Bing (once, recommended)**: Bing Webmaster Tools → Add site → *Import from Google Search Console*
(verifies it) → Settings (top right) → API access → Generate API key → paste it into Studio
Settings → Search → "Bing Webmaster API key", Save, **Test search** (checks the site is verified).

**AI visibility (optional)**: Settings → Search → "AI visibility: ask" (the key is the one under
AI: writing / AI: pictures), then add target queries on the ✨ AI visibility view (💡 Suggest starts
from Google's searches and the live exams). A few cents per query per AI; "queries per check" caps it.

