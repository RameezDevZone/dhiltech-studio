# Moving in from the two old studios

For a Studio on your own computer. The hosted one has its own steps, kept with its server setup (docs/hosting.md).

SkillStar Studio (studio.skillstar.in) and the Social Studio in DHIL Ludo's admin panel keep working until
you switch them off. **The one danger is two studios posting the same approved post.** This order avoids it.

## SkillStar

1. Run the new Studio once (`npm run setup`, `docker compose up -d`, `npm run studio`), then stop it.
2. Make a backup of the old Studio with its own `scripts/backup.sh`. On the AWS host the files are in S3, so
   also copy them: `aws s3 sync s3://<old bucket>/studio/ library/skillstar/ --profile skillstar`.
3. Saved keys and sign-ins only open with the old secret key. Put the old `STUDIO_SECRET_KEY` in the new
   `.env` before you save anything new here. Or keep the new key and connect the accounts again.
4. `./scripts/move-in-skillstar.sh <backup folder>`. It fills the SkillStar database and `library/skillstar`
   here and leaves **posting off**.
5. `npm run studio`, choose SkillStar and look around: calendar, library, connections (**Test** buttons).
   A changed web address means adding the new redirect address in the YouTube and LinkedIn apps, and the new
   webhook address (`/webhooks/whatsapp/skillstar`) in the Meta app.
6. Switch the old Studio off: untick "Post approved items at their time" there, then stop its host.
7. Settings → General here: tick "Post approved items at their time".

SkillStar's backend keeps `/api/v1/studio/*` and the admin's Studio connection page: this Studio uses them.

## DHIL Ludo

Ludo's old Social Studio posts to Facebook and Instagram by itself, so stop that first.

1. In the Ludo admin, move every **scheduled** post back to draft (or let it go out before you start).
2. Export the two collections from the Ludo database:

   ```
   mongoexport --uri "<ludo mongo uri>" --collection studio_posts --jsonArray --out posts.json
   mongoexport --uri "<ludo mongo uri>" --collection studio_media --jsonArray --out media.json
   ```

3. `node bin/studio.mjs import-ludo posts.json media.json --app dhil-ludo`. Running it twice doubles nothing.
   - What was posted stays marked as posted. Everything else comes in as a **draft** to approve here.
   - Where the old studio never learned if a post went out, that platform is left out and the post's notes say so.
   - Archived posts stay behind.
4. Connect DHIL Ludo's Instagram and Facebook here (Settings → Instagram + Facebook) and send one test post.
5. Merge the branch `remove-social-studio` in the Ludo repo. **Pushing it to `main` deploys Ludo's backend, restarts the
   game server and ends running games**: pick a quiet hour. The old `studio_posts` and `studio_media` collections stay in
   its database; delete them when you no longer need them.
