# 📣 Ads

Each app has its own: what the ads in it bring in, and the videos, words and costs of the adverts you pay for.

## Earnings

AdMob for the app, AdSense for its website: last 7, 28 or 90 full days next to as many days before.

1. Google is connected once for the whole Studio, in **Finance → Setup** (the steps are there). **Connect Google** on
   this page starts the same read-only sign-in and comes back here.
2. Click **Read from Google**. The first read takes the last 180 days, later ones the last 45, because Google corrects
   recent days. Nothing is read by itself, so it never wakes the host.

How an app is found: AdMob by the store page the AdMob app is linked to (Google Play id or App Store id in the app's
settings), AdSense by the website's domain. An AdMob app without a store link can't be found.

- All amounts are Google's **estimates**, by the day of the ad account's own time zone. The settled ones are in 💰 Finance.
- Filled (match rate) = requests Google had an ad for. Shown of filled (show rate) = those that were then shown.
  eCPM = earnings for 1,000 ads shown. All worked out from the sums, never from averages of averages.
- **Worth a look** are fixed rules with their reason: an app not linked or not approved, no requests, few filled, many taps.
- Google's API can't show AdMob's payments or policy center, and the Studio changes nothing there: the page links to both.
- If one of the two fails, its old figures stay and the page says why.

## Ad videos

One ad video = one idea: a hook, its words, a status, and one file per shape. For every file the page says where it
fits (measured with ffprobe, which comes with ffmpeg):

| Place | Needs |
|---|---|
| Google App campaign | 10 to 60 s; 16:9, 9:16 or 1:1; on YouTube first |
| YouTube bumper / can't be skipped / Shorts | up to 6 s / up to 15 s / 9:16 up to 60 s; on YouTube first |
| Facebook and Instagram Reels, Stories / feed | 9:16 / 1:1 or 4:5 |

Words: Google headlines 30 and descriptions 90 characters; Meta text 125 and headlines 40; five of each. They pass the
app's copy rules. For a game with game money also: no gold, entry fee, win, earn, prize or cash. **Ready** and
**Running** are refused while a word is wrong or there is no video.

### Import a folder

On the page: **Import a folder's files**, then choose `creatives.json` and its videos together. Or on this computer:

```
node bin/studio.mjs ads-import <folder> --app dhil-ludo
```

```json
{
  "creatives": [
    {
      "id": "family-night",
      "name": "Family night",
      "hook": "POV: the family phone is a board game now",
      "notes": "Which game scenes, which sound",
      "aiLabel": true,
      "texts": {
        "headlines": ["Ludo with the whole family"],
        "descriptions": ["Eight board games on one phone. Play together or against the computer."],
        "primary": ["One phone, four players, one sofa."],
        "metaHeadlines": ["Eight family board games"]
      },
      "files": [
        { "file": "family-night-9x16.mp4", "shape": "9:16" },
        { "file": "family-night-1x1.mp4", "shape": "1:1" }
      ]
    }
  ]
}
```

`id` (small letters, numbers, dashes) and `name` are needed, the rest is optional. Files lie next to `creatives.json`.
Importing again updates and never doubles: the same file name replaces the old cut (and clears its YouTube link, because
that shows the old one). Status, YouTube links and words that the file doesn't mention stay as they are.

## Campaigns

Typed in by hand from Google Ads or Ads Manager: budget, spent, shown, clicks, installs. Out come click rate and cost per
install. An empty box is "not known", never zero, and currencies are never added together. The calculator divides a budget
by the cost you expect; it suggests none.

Later: `PROVIDERS` in `src/ads/campaigns.mjs` is where reading by API goes. Google Ads needs a developer token and an ad
account; Meta an ad account and the `ads_read` permission.

## Before you publish

What to check, with the official pages, in `src/ads/checklist.mjs`. Change a line only after reading its page, and then
`CHECKED` too. `adSwitch` in an app's profile is the link to where its ads are switched on and off for players.
