# 💰 Finance

The whole company's money in one place: sales from every app, AdSense and AdMob, bills, payouts and the figures for
GST returns, with the steps to file them. **You file**, on gst.gov.in: the GST system takes returns only from its own site
or through a licensed provider (GSP). Nothing here is offered to Claude or any other AI.

## Set it up once (Finance → Setup)

1. **Your business**: GSTIN, the day the registration started, monthly or quarterly filing, LUT number and last day. App
   Store sales in India are Apple's to pay GST on (its agreement, Schedule 2, Exhibit B), so they stay out of your return.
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
5. **File GST**: every return since your registration, oldest first, with the due date and about what a late one costs.
   Follow the steps, copy the figures into the named boxes, then click **I filed this**. If a figure changes later, the
   page says so. **GST figures** has the tables behind it and one zip with everything.

A return is due even for a month without sales (a nil return). “Do once” on the same page lists the bank account, the LUT
and the choice of quarterly returns.

## How the figures are made

- Whole paise, never decimals. Months are Indian months. A refund lowers the month it was made in.
- Prices include GST. An invoice's own split is used when there is one.
- Website and Google Play sales to buyers in India: you owe the GST. Buyers abroad and Google's ad payments: exports.
- Test purchases never count. A sale without a price or an exchange rate is left out, and the page says so.
- A month filed as nil that did have sales: click **It was filed as nil** on File GST. Its sales move to the next return,
  with a note, and the portal adds interest (18% a year).
- On quarterly filing, a month with tax to pay needs a payment (PMT-06) by the 25th. Late, it costs interest, not a fee.
- A quarterly choice starts with the quarter you pick; months before it stay monthly.
- Late fees are an estimate (₹50 a day, ₹20 for nil, capped at ₹2,000 and ₹500). The portal works out the real one.
- Reverse-charge GST is always paid in cash. Only the period's own credit is used; older credit is on the GST portal.

These rules were checked against Google's help pages and the GST portal's own guides in December 2026. Rules change: when the portal
says something else, the portal wins. Sales from before the registration started are left out of every return.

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

## Its feedback feed

What people write in the app shows on ⭐ Reviews. It is read from beside the sales feed (`…/studio/finance/sales` → `…/studio/feedback`)
with the same token, or from Settings → Sales → Feedback feed:

```
{ "items": [{ "id": "…", "kind": "suggestion" | "problem" | "praise", "message": "…", "platform": "android",
  "appVersion": "1.2.0", "at": "2026-12-30T06:00:00Z" }] }
```

The app takes out names and contact details before it hands a message over. Newest first.
