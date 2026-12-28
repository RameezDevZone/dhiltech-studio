# Connecting the platforms (once per app)

Each app has its own accounts: choose the app at the top left first, then Settings. The examples
say SkillStar; use the same steps for any app. AI keys and storage are shared by every app.

## Connecting the platforms (once)

**Instagram + Facebook.** Instagram must be a professional account linked to the SkillStar Facebook
Page. developers.facebook.com → Create app (business) → add Facebook Login for Business + Instagram.
Copy App id + secret into Settings. Graph API Explorer → your app → Get User Access Token with
`pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish,
business_management` → paste into Settings → Connect (Studio keeps a non-expiring Page token). Dev
mode is fine for posting to your own accounts.

**YouTube.** Google Cloud project → enable YouTube Data API v3 → OAuth consent screen (External, In
production) → Credentials → OAuth client **Web application** with the redirect URI from Settings →
id + secret into Settings → Connect. Uploads stay private until Google's API audit; then set "Upload
as" to public. Videos are marked not made for kids.

**WhatsApp to your phones (📲).** Approved posts arrive on your and your wife's WhatsApp, to forward to
your Status in two taps (long-press → Forward → My status). Official Cloud API only (never a QR-linked
tool: the number can be banned); it still can't post to Status or a Channel itself.
1. developers.facebook.com → the Studio's Meta app (the Instagram + Facebook one) → Add product →
   WhatsApp → Set up. API Setup shows a free **test number** (sends free messages to up to 5 numbers).
2. API Setup → "To" → add each of your numbers (WhatsApp sends each a code to confirm).
3. Copy the **Phone number ID** into Settings → WhatsApp → "📲 Sender: phone number id".
4. business.facebook.com → Settings → Users → System users → Add (Admin) → Assign assets: the app
   (full control) and the WhatsApp account → Generate token: the app, never expires, permission
   `whatsapp_business_messaging` (+ `whatsapp_business_management`) → paste into "📲 Access token".
5. "📲 Send to": `Me: +91 98765 43210, Wife: +91 91234 56789` (sealed like a password; only names and
   the last 4 digits are kept with each message).
6. "📲 Webhook verify token": any long random text. Save. Then the Meta app → WhatsApp → Configuration →
   Webhook → callback URL `https://<your studio>/webhooks/whatsapp/<app id>` + the same verify token →
   Verify and save (the Studio must be awake) → Webhook fields → subscribe **messages**.
7. From each phone send "hi" to the test number: that opens WhatsApp's 24-hour window.
8. Open an approved post → 📲 Send to our phones. It shows ⏳ sent → ✓ delivered → ✓✓ read per person.

Posts with the WhatsApp platform are sent automatically at their time too (as well as the 💬 export).
**The 24-hour rule:** a free message only reaches someone who wrote to the number in the last 24 hours;
otherwise WhatsApp drops it (the webhook says so). Optional fix: in WhatsApp Manager → Message templates
create `skillstar_post_image` (header IMAGE, body e.g. `Today's SkillStar post: {{1}}`) and
`skillstar_post_video` (header VIDEO), and put their names in the two "Fallback template" fields: then the
picture/reel comes as that template, and your reply (any message) brings the full post with its caption.
Without templates, just reply to the number now and then. The webhook only reaches the Studio while it's
awake (it is for a few minutes after each scheduled post); events older than 30 minutes are recorded
only, never sent on.

**LinkedIn.** linkedin.com/developers → Create app (linked to the company page) → products Share on
LinkedIn + Sign In with LinkedIn (OpenID); Community Management API for posting as the page (set
Company page id) → add the redirect URL from Settings → id + secret into Settings → Connect. Sign-ins
last 60 days.

## Google Play reviews

The **⭐ Reviews** tab collects the Android app's Google Play reviews and helps you answer them. Play's
API only returns reviews **with text** from the **last 7 days** (star-only ratings never come through),
so the Studio collects them daily at the search check's time (the AWS host wakes once for both) and
keeps the history; edited reviews keep what they said before. The tab shows the average rating (all
time and last 30 days), stars, ratings by app version (a bad release shows up here first), what
reviews talk about, the reply rate and how fast you reply. The tab's badge counts reviews waiting for a
reply (red when one is urgent).

With an AI set up (Settings → AI: editing or AI: writing), every new review gets a **drafted reply**:
at most 350 characters (Play's limit), in the reviewer's language, thanking them, and for a problem
saying sorry and pointing to support@skillstar.in; no promises, refunds or personal details in
public. The AI also tags the review (bug, payment, content request, praise…) and marks urgent ones.
Only the review's words go to the AI, never the reviewer's name. Edit the draft if you like; the copy
rules check it; **Send reply** posts it on Google Play. Nothing is ever sent without that click
(Claude can draft with `review_reply_draft`, never send). Reviews are never used in posts.

**Setup (once)**: Play Console → Users and permissions → Invite new users → the service account's
email (the Search Console one is fine) → app permission **Reply to reviews**. In that service
account's Google Cloud project, enable the **Google Play Android Developer API**. Studio Settings →
Google Play: tick "Collect Google Play reviews daily" (the key can stay blank to reuse the Search
key), Save, **Test**, then **Collect now** on the Reviews tab.

## Growing the pages: results, comments, collabs

There's no cheat code for reach, but the Studio covers the levers that work (Plan tab → 🚀 Growing the
pages explains them):

- **One ask per post, answers in the post.** Every weekly slot names its one action (comment an
  answer, save, try, read, share) and numbered series ("Puzzle of the week #12") tell people what
  they get by following. The copy check blocks engagement bait ("like and share", "tag 3 friends").
- **📊 Story polls.** Monday's and Friday's puzzles come with a poll picture and the poll's words.
  Instagram's API can't add stickers: share the picture to your Story from the post drawer, add the
  Poll sticker over the empty box, paste the question and answers.
- **📈 Results** tab: once a day (the search check's time) the Studio reads each recent post's views,
  reach, watch time, saves, shares, follows and profile visits from Instagram, Facebook and YouTube,
  plus, with the SkillStar token, app installs per post and new families per day (counts only). It
  compares this week with last and says what to test next (people leave the reel early → a clearer
  opening; views but no follows → a series; profile visits but no installs → the bio and a pinned post).
- **💬 Comments** tab: new comments are read about 45 minutes and 3 hours after each post (the AWS
  host wakes for it) and daily; an AI drafts a helpful reply (the puzzle's explanation, for an answer).
  **Send reply** posts it; nothing is sent without that click. Challenge posts aren't here.
- **🤝 Partners and collabs**: keep teachers, tuition centres and parenting pages in Plan → Partners;
  a post's 🤝 Collab field adds up to 3 who agreed (Instagram invites them; it shows on their profile
  once they accept).
- **🧪 Trial reels**: a reel set to Trial goes to non-followers first. If Instagram refuses the trial
  setting for an uploaded file, the publish result says so: post that one as a trial from the app.
- **Focus (optional)**: Settings → Growth → focus classes / subjects narrows the puzzles to one group.

**Setup (once)**: connect Instagram + Facebook again with the token's new permissions
(`instagram_manage_insights`, `read_insights`, `pages_manage_engagement`), and Settings → YouTube →
Reconnect (YouTube Analytics). The Plan checklist ticks itself when both are done.

