# 💰 Finance

The whole company's money in one place: sales from every app, AdSense and AdMob, bills, payouts and the figures for
GST returns. It prepares; **you or your accountant file**. Nothing is ever sent to the GST portal, and nothing here is
offered to Claude or any other AI.

## Set it up once (Finance → Setup)

1. **Your business**: GSTIN, monthly or quarterly filing, LUT number and last day, and who pays the GST on App Store
   sales in India. Ask your accountant about the last one; until it's set, those sales stay out of the GST figures.
2. **Each app**: service code (SAC) and GST rate.
3. **AdSense and AdMob**: a Google Cloud client (the page lists the steps), then **Connect Google** with the account
   that owns them. Both APIs only work with a person's sign-in. The Studio asks for read-only access.
4. **Sales from each app**: the app's Settings → Sales. SkillStar's feed uses the Studio token it already has; DHIL
   Ludo's needs the token kept in its server's secret (`STUDIO_FINANCE_TOKEN`).

## Each month

1. **Ads**: enter the amount Google finalised, your export invoice number and the exchange rate.
2. **Sales**: add Google Play's earnings report. It fills in the buyer's state and Google's fee.
3. **Expenses**: add bills with their PDF. Google's and Apple's service fees go here too.
4. **Payouts**: what reached the bank, TDS and TCS, with the FIRC for money from abroad.
5. **GST**: clear what's under “Check first”, download the zip, file, then click **I filed this**. If a figure changes
   later, the page says so.

## How the figures are made

- Whole paise, never decimals. Months are Indian months. A refund lowers the month it was made in.
- Prices include GST. An invoice's own split is used when there is one.
- Website and Google Play sales to buyers in India: you owe the GST. Buyers abroad and Google's ad payments: exports.
- Test purchases never count. A sale without a price or an exchange rate is left out, and the page says so.
- Reverse-charge GST is always paid in cash. Only the period's own credit is used; older credit is on the GST portal.

These rules were checked against Google's help pages and public guidance in December 2026. Your accountant's word wins.

## A new app's sales feed

One endpoint, and the app shows up in Finance with no code here:

```
GET <Settings → Sales → Sales feed>?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z
Authorization: Bearer <Sales feed token>

{ "app": "my-app", "sales": [{
  "id": "…", "channel": "web" | "google" | "apple", "at": "2026-12-10T06:00:00Z", "item": "100 credits",
  "amountMicros": 99000000, "currency": "INR", "country": "IN", "state": "32", "reference": "GPA.…",
  "invoiceNo": "", "gstRate": 18, "taxablePaise": 8390, "gstPaise": 1510,
  "refunds": [{ "at": "…", "amountMicros": 99000000, "reference": "" }], "test": false }] }
```

- `amountMicros` is what the buyer paid, GST included, in millionths. `null` when the store didn't say.
- Return sales **made or refunded** in the period.
- Never send a name, email, phone or account id. The Studio drops every field not listed above.
