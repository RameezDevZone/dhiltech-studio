---
name: promo
description: Make marketing for a Dhil Tech app (SkillStar, DHIL Ludo, or any app in Dhil Tech Studio): posters, reels, UGC videos, phone recordings, captions, the week's plan, store listings (ASO) and SEO work, queued as drafts for the owner's approval. Use when asked for a post, poster, reel, UGC video, this week's promotion, a store listing or keywords for one of the apps.
---

# /promo: marketing for one Dhil Tech app

**Which app?** Each app has its own MCP connection: `dhiltech-studio-<app>` (`dhiltech-studio-skillstar`,
`dhiltech-studio-dhil-ludo`). Work on one app at a time and use only that connection's tools. If the owner didn't say which
app and it isn't obvious, ask. **For SkillStar, read `skillstar.md` in this folder next**: its rules are stricter.

Tools won't connect? The Studio isn't running: `docker compose up -d`, then `npm run studio`, then `/mcp`.

## Always
- Drafts only. The owner approves, publishes, replies and changes the stores. Never look for a way around it.
- Claims come only from `studio_brief`. Never invent a feature, number, review, player or result. Never name another app.
- Every post is useful or fun on its own and asks for one thing. No urgency, no "tag a friend", no "like and share".
- Simple English a tired person reads at a glance. Headline: 8 words or fewer.
- DHIL Ludo: Gold and Cowries have no cash value. Never "win money", "cash" or "earn". Ads speak to adults.

## A post
1. `studio_brief`, then `post_results` (make more of what worked) and `list_queue` (don't repeat).
2. Real screens: `list_library`; for fresh ones `phone_status`, then `phone_screenshot` / `phone_record` (test account only).
3. Write, `check_copy`, fix every error.
4. `render_poster` or `render_video`. **Look at the preview**: nothing cut off, the screen readable. Fix and render again.
5. `queue_post` with the slot's date and platforms. It must come back with `checks.ok: true`.
6. Tell the owner what's waiting, for when and where, with the link.

## Other things to ask for
- `week` → `plan_week`, then fill each slot from its brief.
- `ugc <idea>` → `ugc_save_script` with 2-3 different hooks. The owner films it in 🎬 UGC videos. The script says who is on
  camera (team, paid, gifted); never write a pretend customer.
- `store` → `aso_report`, then `aso_check_listing` until it passes, then `aso_save_listing`. A language you can't judge needs a
  native reader: say so. `store_pictures` makes the screenshots.
- `seo` → `search_report` + `seo_targets`, then `seo_audit_page` on the page that should answer the search. Say the exact
  change to make on the website.
- `results`, `comments` → `post_results`, `comment_inbox` + `comment_reply_draft` (the owner sends).
