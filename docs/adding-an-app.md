# Adding an app

**In the browser**: 🏠 All apps → ➕ Add an app. The profile is kept in the database. Do this first.

**In the repo**, when an app needs its own artwork, rules or a hand-written week: make `apps/<id>/app.json`
(`<id>`: small letters, numbers and dashes; it never changes later). `apps/dhil-ludo/app.json` is the example
to copy. Restart the Studio.

| Part | What it is |
|---|---|
| `name`, `description`, `audience`, `voice`, `facts` | What the writers may say. `facts` is the only source of claims: keep it true |
| `siteUrl`, `app.playId`, `app.appStoreId` | Links, ASO, Play reviews, phone recordings |
| `colors`, `moods`, `fontSet` (`friendly`, `heritage`, `clean`) | How posters and reels look |
| `disclaimer` + `disclaimerWhen` | A line added to a caption when it mentions something (Ludo: Gold has no cash value) |
| `copyRules.sets`, `.blocked`, `.competitors` | Extra copy rules (`src/ruleSets.mjs`). Competitor names are blocked everywhere |
| `plan` | Pillars, themes and weekly slots. Without it the app gets a sensible default week |
| `presets`, `art` | Ready-made posters and painted backgrounds |
| `features` | Special parts of the Studio: `exams`, `content`, `family`, `heritage` |
| `aso.json` beside it | Store listings and keywords to start from |

Pictures go in `apps/<id>/brand/` (`icon`, `logo`) and `apps/<id>/art/`. Edits made on the All apps page win over the file;
**↩︎ Undo my edits** there goes back to it.

If an app needs new behaviour, add a feature flag (`FEATURES` in `src/registry.mjs`) and guard the code with
`has("<feature>")`. Don't write `if (id === "…")`.
