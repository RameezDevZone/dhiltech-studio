// 📣 Before you publish: what to check and where the platforms say it. Read on CHECKED; the pages win.
import { brand } from "../brand.mjs";

export const CHECKED = "2027-01-01";
export const LINKS = {
  admobHome: ["AdMob", "https://admob.google.com/v2/home"],
  admobApps: ["Apps and ad units", "https://admob.google.com/v2/apps/list"],
  admobBlocking: ["Blocking controls", "https://admob.google.com/v2/pubcontrols"],
  admobPolicy: ["AdMob policy center", "https://admob.google.com/v2/policycenter"],
  admobPayments: ["AdMob payments", "https://admob.google.com/v2/payments"],
  adsenseHome: ["AdSense", "https://adsense.google.com/adsense/u/0/home"],
  adsenseSites: ["Sites", "https://adsense.google.com/adsense/u/0/sites/my-sites"],
  adsensePolicy: ["AdSense policy center", "https://adsense.google.com/adsense/u/0/policy-center"],
  adsensePayments: ["AdSense payments", "https://adsense.google.com/adsense/u/0/payments"],
  googleAds: ["Google Ads", "https://ads.google.com/aw/campaigns"],
  metaAds: ["Meta Ads Manager", "https://adsmanager.facebook.com/adsmanager/manage/campaigns"],
  googleGames: ["Google: gambling and games", "https://support.google.com/adspolicy/answer/15132179"],
  googleSpecs: ["Google: App campaign specs", "https://support.google.com/google-ads/answer/17091671"],
  googleCreative: ["Google: better assets, AI label", "https://support.google.com/google-ads/answer/6167158"],
  googleMislead: ["Google: misrepresentation", "https://support.google.com/adspolicy/answer/6020955"],
  metaGames: ["Meta: online gambling and games", "https://transparency.meta.com/policies/ad-standards/restricted-goods-services/gambling-games"],
  indiaLaw: ["PRS: India's Online Gaming Bill, 2025", "https://prsindia.org/billtrack/the-promotion-and-regulation-of-online-gaming-bill-2025"],
};

export function checklist() {
  const game = brand.copyRules.sets.includes("virtual-currency");
  return {
    checked: CHECKED,
    sections: [
      ...(game ? [{ title: "A game with game money", items: [
        { text: "No Gold, Cowries, entry fee or shop prices anywhere in the picture, and no “win”, “earn”, “prize” or “cash” in the words. The Studio checks the words; look at the picture yourself." },
        { text: "Aim at adults: 18 and over on every platform. Nothing that is made for children." },
        { text: "Google: games like those in a casino need a certificate first, and running them without one can close the account. A family board game without prizes isn't described there as one, but Google decides.", links: ["googleGames"] },
        { text: "Meta: a free game that doesn't copy gambling and gives nothing of value may run without permission. The same page also lists India among the countries where “Social Casino and Free to Play ads” are not permitted. Ask Meta's support before paying for ads in India.", links: ["metaGames"] },
        { text: "India: the law on online gaming forbids adverts for online money games, and counts coins that can be bought and staked among the “stakes”. Ask a lawyer before advertising in India while game money is sold and staked.", links: ["indiaLaw"] },
      ] }] : []),
      { title: "The video", items: [
        { text: "Google App campaigns take 10 to 60 seconds in three shapes (16:9, 9:16, 1:1), up to 20 videos, and only from YouTube. Upload them there first, as Public or Unlisted.", links: ["googleSpecs"] },
        { text: "Show the game in the first 2 to 3 seconds, and put the words on screen: many people watch without sound.", links: ["googleCreative"] },
        { text: "Show only what the version in the store can do.", links: ["googleMislead"] },
        { text: "Pictures, voices or game art made with AI: switch on the AI label in Google Ads and in Ads Manager, or write it in the video. Several countries, India among them, ask for it.", links: ["googleCreative"] },
        { text: "No pretend customers and no invented reviews. A real person in the video has agreed in writing." },
      ] },
      { title: "The campaign", items: [
        { text: "Say that the app has ads and in-app purchases where the platform asks." },
        { text: "Start small, with one country and a daily budget you can lose. Change one thing at a time, and give it about a week." },
        { text: "Write what you paid and what came of it under Campaigns.", links: ["googleAds", "metaAds"] },
      ] },
    ],
    // What Google's APIs can't change, and where it is changed.
    consoles: [
      { title: "AdMob", links: ["admobHome", "admobApps", "admobBlocking", "admobPolicy", "admobPayments"] },
      { title: "AdSense", links: ["adsenseHome", "adsenseSites", "adsensePolicy", "adsensePayments"] },
      { title: "Paying for ads", links: ["googleAds", "metaAds"] },
    ],
    links: LINKS,
    // Where the app's own switch for ads is (app.json → "adSwitch"): its admin work stays in its own portal.
    adSwitch: /^https:\/\//.test(brand.adSwitch || "") ? brand.adSwitch : "",
  };
}
