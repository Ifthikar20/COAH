# Core of a Human

The website for Core of a Human, a new online community for people who share human thoughts and values. The community is not open yet, so the site does one job: it lets people join the **waitlist** with their email address and, if they choose, opt in to the planned **newsletter**.

Only an email address is collected, never a name. Permission is handled carefully: people opt in explicitly, confirm by email, and can unsubscribe or delete their data at any time.

**What a visitor experiences**

1. They type their email address into the card on the home page, tick the newsletter box if they want it (it is never ticked for them), confirm they are old enough and agree to the Terms, and press the button.
2. They receive one **confirmation email**. Its link opens a page with a button; pressing the button puts them on the list. Until then nothing else is sent to them, and a sign-up that is never confirmed is deleted automatically. Someone whose address was typed in by somebody else can remove it straight away with a link in the same email.
3. They receive a short **welcome email**, a receipt of what they signed up for.
4. Every email ends with links to **email preferences** and **unsubscribe**. On the preferences page they can change what they receive, unsubscribe, or delete their data. The same page is linked from the site, for people who no longer have an email from you.

This README is written for the owner of the site. You do not need to be a developer to follow sections 1 to 8. Section 9 is for developers.

## Contents

1. [Before you launch](#1-before-you-launch)
2. [Putting it online](#2-putting-it-online)
3. [Environment variables](#3-environment-variables)
4. [Test it after deploying](#4-test-it-after-deploying)
5. [After launch: your list](#5-after-launch-your-list)
6. [Sending email to the list later](#6-sending-email-to-the-list-later)
7. [Saving subscribers to beehiiv](#7-saving-subscribers-to-beehiiv) (optional)
8. [Changing things](#8-changing-things)
9. [For developers](#9-for-developers)

---

## 1. Before you launch

Work through this list in order. The last step checks the earlier ones for you.

### Step 1. Fill in your details

Open `src/content/legal.ts`. Every value you still have to provide looks like this:

```ts
legalName: todo("legal name of the person or company that runs Core of a Human"),
```

Replace the whole `todo("...")` with your answer in quotes, and keep the comma:

```ts
legalName: "Jane Doe",
```

Until a value is filled in, the Privacy Policy and Terms show it as a highlighted gap, and the emails leave it out.

**About you (the "operator")**

| Value | What to write | Why it is needed |
| --- | --- | --- |
| `legalName` | The person or company legally responsible for the site and the list. | Privacy law (the GDPR, for example) requires you to say who is responsible for people's data; a brand name alone is not enough. It is also printed at the foot of every email, because email law expects the sender to be identified. |
| `postalAddress` | A postal address where you can receive mail. A P.O. box or a registered mailbox service is accepted, so it does not have to be your home. | US law (CAN-SPAM) and Canadian law (CASL) require a valid postal address in every commercial email. It is printed in every email and in the Privacy Policy. |
| `contactEmail` | An inbox that somebody reads. | People must be able to reach you, and some will reply to an email to unsubscribe. Those requests count and must be honoured. |
| `privacyEmail` | The inbox for privacy requests. It can be the same as `contactEmail`. | The Privacy Policy tells people where to send requests to see, correct or delete their data. |
| `location` | The country, and state or province, where you are based. | The Privacy Policy says where you are based. That affects which rules apply and which regulator people can turn to. |
| `governingLaw` | The law the Terms are governed by, for example "the State of California, USA". | Terms need to say which law applies to them. Ask your lawyer if unsure. |

**Defaults you may want to change** (same file)

| Value | Default | Meaning |
| --- | --- | --- |
| `minimumAge` | `18` | The age a visitor confirms on the card. 18 keeps the Terms an agreement between adults. 16 is the lowest workable value; never go lower. |
| `retention.unconfirmedDays` | `14` | A sign-up that is never confirmed is deleted after this many days. |
| `retention.confirmationLinkDays` | `7` | A confirmation link stops working after this many days. Keep it no larger than `unconfirmedDays`. |

The sign-up card, the Privacy Policy, the Terms and the emails all read these numbers from the file, so the text and the behaviour stay in step.

**The companies that handle the data for you** (`serviceProviders`, same file)

The Privacy Policy names every company that processes people's data on your behalf. You only know these once you have chosen where to host the site and the database (section 2), so come back to this after that:

- **Hosting** and **database**: the company's legal name, the country and region where it runs your site or stores your data, how long it keeps its own logs or backups, and the safeguard it uses for data leaving Europe (its privacy pages or data processing agreement say which: usually the EU-US Data Privacy Framework or Standard Contractual Clauses).
- **Email** (Resend is already filled in): how long Resend keeps delivery logs on the plan you use.
- **Newsletter** (beehiiv): only if you connect beehiiv (section 7). Fill in its legal name, how long it keeps data, and its transfer safeguard. If you do not use beehiiv, delete this entry.

Also in that file:

- `representatives`: an operator outside the EU or the UK that offers its service to people there may have to appoint a local representative. Decide this with your lawyer; `"Not appointed"` is a valid answer once you have decided.
- `termsSettings.liabilityCap`: the most you can owe one person under the Terms, for example "100 US dollars".

### Step 2. Accept your providers' data processing agreements

Your host, your database provider and Resend each offer a data processing agreement (often called a DPA). Where the GDPR applies you need one with each of them. Accept them in each provider's dashboard and note the dates somewhere safe.

### Step 3. Have a lawyer review the Privacy Policy and the Terms

**The Privacy Policy (`/privacy`) and the Terms (`/terms`) are drafts. They were written without legal review and are not legal advice.** They describe what this site really does, but only a lawyer who knows where you are based and who your visitors are can confirm they are right for you. Do this before the site goes live.

If the lawyer changes any wording that visitors agree to on the sign-up card, read ["Consent wording"](#consent-wording) in section 8 first.

### Step 4. Add your channels when they exist

`src/content/site.ts` lists X, YouTube and TikTok. A channel without an address is shown as coming soon, without a link. When the YouTube and TikTok channels exist, put their full addresses in place of `null`:

```ts
{ id: "youtube", label: "YouTube", handle: "@your-handle", url: "https://www.youtube.com/@your-handle" },
```

### Step 5. Run the launch check

On a computer with [Node.js](https://nodejs.org) 20.9 or newer, in the project folder:

```bash
npm run check:launch
```

It lists every detail that is still missing, shows the minimum age and the retention periods so you can see them, checks your settings, and ends with the things only you can check. It reports "Not ready yet" until nothing blocks the launch.

The check can only see settings on the computer it runs on. To have it check the settings from section 3 as well, put them in a file called `.env.local` in the project folder (copy `.env.example` to start). Git ignores that file, so it is not uploaded to GitHub.

---

## 2. Putting it online

You need four things: a domain name, a database, an email provider, and a host that runs the site.

### Step 1. Create a Postgres database

The site stores the list in a Postgres database. Any provider of hosted Postgres works (Neon and Supabase are two examples).

1. Create a database. If you are asked for a region, pick one near your host and note it for the Privacy Policy (section 1, step 1).
2. Find the **connection string** in the provider's dashboard. It is one long line that starts with `postgres://` or `postgresql://` and contains the password. If the provider offers a "pooled" connection string, take that one. Copy it exactly as shown.
3. Keep it for step 3, where it becomes `DATABASE_URL`.

You do not need to create any tables. The site creates its own (their names start with `coah_`) the first time somebody uses it.

### Step 2. Set up email with Resend

Confirmation emails are sent through [Resend](https://resend.com).

1. **Create a Resend account.**
2. **Add your domain** under Domains. Resend asks which region to send from; this cannot be changed later, so choose deliberately. Resend recommends sending from a subdomain such as `send.your-domain.com`.
3. **Add the DNS records Resend shows you** at the company where your domain is registered. Add exactly the records shown, nothing more. If your DNS provider offers a "proxy" option (Cloudflare does), switch it off for these records. Then press Verify in Resend. Verification usually takes minutes, sometimes longer.
4. **Add a DMARC record.** Resend does not create this one. At your DNS provider add a record of type `TXT` with the name `_dmarc` and this value:

   ```
   v=DMARC1; p=none
   ```

   If your domain already has a `_dmarc` record, leave it as it is. Gmail, Yahoo and Outlook require this record from senders of large volumes, and having it from the first email protects your delivery.
5. **Check that tracking is off.** In the settings of your domain in Resend, make sure **open tracking** and **click tracking** are both switched off. The Privacy Policy promises that your emails contain no tracking, and with tracking on that promise would be false.
6. **Create an API key** under API Keys. "Sending access" limited to your domain is enough. Copy the key (it starts with `re_`); it becomes `RESEND_API_KEY`.
7. **Decide your sender**, which becomes `EMAIL_FROM`, for example `Core of a Human <hello@send.your-domain.com>`. The part after the `@` must be exactly the domain you verified. If that address cannot receive mail, also set `EMAIL_REPLY_TO` to an inbox somebody reads.

Resend's free plan limits how many emails you can send per day. Check that limit against the number of sign-ups you expect around launch: every sign-up needs one confirmation email, and when the limit is reached the visitor is told the email could not be sent and to try again.

### Step 3. Prepare your settings

Collect the values described in [section 3](#3-environment-variables). You will need the connection string and API key from the steps above, plus two things you create yourself: a secret (`APP_SECRET`) and a password (`ADMIN_PASSWORD`).

### Step 4. Deploy the site

The site runs on any host that runs Node.js applications. These steps use [Vercel](https://vercel.com).

1. Put this project in a GitHub repository, if it is not in one already.
2. In Vercel, choose **Add New > Project** and import the repository. Vercel recognises it as a Next.js project; leave the build settings as they are.
3. Open **Environment Variables** and add every setting from section 3.
4. Press **Deploy**.
5. Under **Settings > Domains**, add your domain and follow the DNS instructions.
6. Make sure `NEXT_PUBLIC_SITE_URL` is exactly the address visitors end up on (for example `https://your-domain.com`, or `https://www.your-domain.com` if the site lives on "www"). If you change it, or any other setting, **redeploy**: settings only take effect on a new deployment.
7. Leave Vercel's Web Analytics and Speed Insights switched off. The Privacy Policy says the site uses no analytics.

Then run the test in [section 4](#4-test-it-after-deploying).

On a host other than Vercel, the commands are `npm ci`, `npm run build` and `npm start`, with the same settings and Node.js 20.9 or newer.

### What happens when something is missing

| Missing | What the live site does |
| --- | --- |
| `DATABASE_URL`, or `APP_SECRET` (or a secret shorter than 32 characters) | The page works, but every sign-up is answered with "Sign-ups are paused on this site right now." Nothing is stored. |
| `RESEND_API_KEY` or `EMAIL_FROM` | Every sign-up is answered with "Sign-ups are paused on this site right now." Without email nobody could confirm their address, so the site does not take addresses at all. |
| Your legal name, postal address or contact email in `src/content/legal.ts` (section 1, step 1) | Every sign-up is answered with "Sign-ups are paused on this site right now.", because every email must carry them. |
| `CRON_SECRET` | The daily clean-up is off. Unconfirmed sign-ups are then only deleted when somebody signs up or you open `/admin`, so on a quiet site one can stay longer than the 14 days the Privacy Policy promises. |
| `NEXT_PUBLIC_SITE_URL` | On Vercel the site falls back to the address Vercel gave the project. On other hosts the links in emails point to `localhost` and do not work. Set it. |
| `ADMIN_PASSWORD` | The owner's overview and the list download are switched off. |

---

## 3. Environment variables

"Environment variables" are settings you enter at your host, outside the code, so that passwords never end up in the repository. `.env.example` lists the same settings with the same names.

| Name | Required? | What it does | Example |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | Connection string of your Postgres database. (`POSTGRES_URL` is read instead when this is empty; some hosts create that name for you.) | `postgres://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require` |
| `APP_SECRET` | Yes | A long random text, at least 32 characters. It signs the links in every email so that nobody can forge them. | See below |
| `NEXT_PUBLIC_SITE_URL` | Yes | The public address of the site, starting with `https://`, without a slash at the end. Every link in every email starts with it. | `https://your-domain.com` |
| `RESEND_API_KEY` | Yes | API key from Resend. Needed, together with `EMAIL_FROM`, to send confirmation emails; without both the live site takes no sign-ups. | `re_xxxxxxxxxxxxxxxxxxxxxxxx` |
| `EMAIL_FROM` | Yes | Who the emails come from. The address must be on the domain you verified with Resend. | `Core of a Human <hello@your-domain.com>` |
| `EMAIL_REPLY_TO` | Optional | Where replies go, if that is a different inbox. Somebody must read it. | `hello@your-domain.com` |
| `ADMIN_PASSWORD` | Recommended | Password for the owner's overview at `/admin` and the list download. Use a long one: it protects every address on the list. | (choose your own) |
| `CRON_SECRET` | Recommended | Protects the daily clean-up at `/api/cron/purge`, which deletes sign-ups never confirmed within 14 days. On Vercel the daily job in `vercel.json` sends it by itself; elsewhere, have a scheduler call that address once a day with the header `Authorization: Bearer <CRON_SECRET>`. Create it like `APP_SECRET`, but use a different value. | (random, like `APP_SECRET`) |
| `BEEHIIV_API_KEY` | Optional | API key from beehiiv, to keep the newsletter list in beehiiv (section 7). | (from beehiiv) |
| `BEEHIIV_PUBLICATION_ID` | Optional | Your beehiiv publication's ID. Needed together with `BEEHIIV_API_KEY`. | `pub_00000000-0000-0000-0000-000000000000` |
| `BEEHIIV_AUDIENCE` | Optional | Who is copied to beehiiv: `newsletter` (the default) or `all`. Read the warning in section 7 before choosing `all`. | `newsletter` |
| `BEEHIIV_WEBHOOK_SECRET` | Optional | Paid beehiiv plans: the signing secret of the webhook, so unsubscribes made in beehiiv reach the site straight away. | `whsec_...` |
| `TRUSTED_PROXY_HOPS` | No | Leave empty on Vercel. Only if the proxies in front of the site add to the `X-Forwarded-For` header instead of replacing it: how many of them there are (1 to 10), so the abuse limits see each visitor's real address. | `1` |
| `TEST_DATABASE_URL` | No | For developers only: runs the tests against a real Postgres server. Never set it at your host. | `postgres://...` |

**Creating `APP_SECRET`.** Run this on any computer with Node.js and copy the line it prints:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**Never change `APP_SECRET` after launch.** Every link the site has ever emailed is signed with it. If you change it, all of those links stop working at once, including the unsubscribe links in emails people already have, which the law expects to keep working. Store a copy somewhere safe, such as a password manager.

If a value contains a dollar sign and you put it in a `.env` file, write `\$` instead of `$`.

---

## 4. Test it after deploying

Do this once on the live site, with your own email address, before you tell anyone about it.

1. **Sign up.** Open the site, enter your address, tick the newsletter box and submit. The card should tell you to check your inbox.
2. **Confirm.** Open the confirmation email. Check that it comes from your sender address and that the footer shows your legal name, postal address and contact email. Follow the link and press the button on the page.
3. **Read the welcome email.** It should state what you signed up for and end with links to email preferences and unsubscribe. Hover over the links: they should start with your own domain. If they start with some other address, click tracking is still on at Resend.
4. **Check authentication.** If your address is at Gmail, open the email's menu and choose "Show original". SPF, DKIM and DMARC should all say PASS.
5. **Look at your list.** Open `/admin` on your site and sign in (section 5). "On the list" should count you, and under "Setup" the confirmation emails and the database should be fine.
6. **Test one-click unsubscribe.** This is the button Gmail, Yahoo and others show next to your sender name. They do not open a page; their servers send a request, and they need a plain "OK" in return.

   In the welcome email, copy the address of the **Unsubscribe** link. It looks like `https://your-domain.com/unsubscribe?token=LONG_TEXT`. Take the long text after `token=` and run this in a terminal, with your domain and your token:

   ```bash
   curl -i -X POST -d "List-Unsubscribe=One-Click" "https://your-domain.com/api/unsubscribe?token=PASTE_THE_TOKEN_HERE"
   ```

   The first line of the answer must be `HTTP/2 200` (or `HTTP/1.1 200 OK`), and there must be **no** line starting with `location:`. A `301`, `302`, `307` or `308` means the request was redirected, which mail providers do not follow. The usual cause is that `NEXT_PUBLIC_SITE_URL` is not exactly the address the site answers on ("www" or no "www", `http` instead of `https`).

   This really unsubscribes you. Reload `/admin`: you should now be counted under "Unsubscribed".
7. **Try the pages by hand.** Sign up and confirm again. This time click **Unsubscribe** in the email: it should open a page with a button, and nothing should happen until you press it. Then open **Email preferences** from an email and try "Delete my data".
8. **Try the "not me" link.** Sign up once more, and in the confirmation email use **Remove this address** instead of confirming. The address should disappear from "Waiting to confirm".

---

## 5. After launch: your list

### Seeing and downloading the list

- **Overview:** open `https://your-domain.com/admin`. It shows numbers only, never addresses: how many people are on the list, how many of them opted in to the newsletter, how many are waiting to confirm, how many unsubscribed, and how many confirmed in the last 7 and 30 days. It also tells you whether confirmation emails and the database are set up, and links to the two downloads.
- **Download:** `https://your-domain.com/api/admin/export` downloads the list as a CSV file, which opens in any spreadsheet program.

Your browser asks for a user name and a password. The user name can be anything; the password is your `ADMIN_PASSWORD`. After ten wrong passwords from the same network, sign-in is blocked for up to 15 minutes.

The download contains only people who are on the list (status `active`). To include everyone, add `?include=all` to the address: `https://your-domain.com/api/admin/export?include=all`.

Treat the file as confidential. Keep it only as long as you need it, and do not send it by email.

### What the columns mean

| Column | Meaning |
| --- | --- |
| `email` | The address, in lower case. If it starts with `+`, `-`, `=` or `@`, the file puts an apostrophe (`'`) in front so that spreadsheets do not treat it as a formula. Remove the apostrophe before using the address elsewhere. |
| `status` | `pending`, `active` or `unsubscribed`. See below. |
| `verified` | `true` when the owner of the address confirmed it through an emailed link. `false` for an address that has not confirmed yet, and for one added while confirmation emails were not set up. |
| `waitlist` | `true` when the person wants waitlist emails (their place, and the invitation when the community opens). |
| `newsletter` | `true` when the person opted in to the newsletter. |
| `consent_version` | Which version of the consent wording the person agreed to (`CONSENT_VERSION` in `src/content/legal.ts`). |
| `source` | Which page the form was submitted from: `home` or `newsletter`. |
| `created_at`, `confirmed_at`, `unsubscribed_at` | When the address was first entered, first confirmed, and unsubscribed. Times are in UTC. |
| `beehiiv_state` | Only matters if you connected beehiiv (section 7). `subscribed`: beehiiv has this person. `unsubscribed`: they are unsubscribed in beehiiv. `none`: they were never sent to beehiiv (for example because they did not opt in to the newsletter). |
| `manage_url` | This person's own email preferences page. |
| `unsubscribe_url` | This person's own unsubscribe page. Every email you send them must contain it. |

### What the statuses mean

- **`pending`**: the address was entered in the form, but its owner has not confirmed it. They have only ever been sent a confirmation email. **Never email a pending address.** Pending sign-ups are deleted automatically after 14 days (`retention.unconfirmedDays`).
- **`active`**: the person is on the list. Look at the `waitlist` and `newsletter` columns to see what they asked for: someone can leave the waitlist and keep the newsletter, or the other way round.
- **`unsubscribed`**: the person was on the list and opted out of everything. The row is kept only as a do-not-email record, so that the address is not emailed again by mistake, until the person asks for their data to be deleted. **Never email an unsubscribed address, for any reason.**

Someone who unsubscribes before ever confirming is simply deleted; there is nothing to keep a record of.

### When someone writes to you asking to be removed

A reply that says "take me off your list" counts exactly like a click on the unsubscribe link, and a request to delete their data must be honoured too. Act on these within two working days (a deletion request within one month at the latest).

1. Download the list with `?include=all` and find the person's row.
2. To **unsubscribe** them: open the address in their `unsubscribe_url` column and press "Unsubscribe from all emails".
3. To **delete their data**: open the address in their `manage_url` column, tick "Yes, delete my data" and press "Delete my data". This removes their address and their consent history from your database. If beehiiv is connected, the site also deletes them in beehiiv (section 7).
4. Reply to tell them it is done. Keep a short note for yourself (the date and what was asked, not more than you need) in case a regulator ever asks how you handle requests.

If you cannot find the address, it is not on your list; tell them so.

Two honest limits: your email provider keeps its own delivery logs for a while (the Privacy Policy states how long), and your database provider's backups expire on their own schedule. Deleting someone on the site does not reach into those.

### Housekeeping the site does for you

- Unconfirmed sign-ups are deleted after 14 days. The clean-up runs once a day through `/api/cron/purge` when `CRON_SECRET` is set (on Vercel, by the job in `vercel.json`), and also after sign-ups and when you open `/admin` or download the list, at most once every six hours.
- The site's database never holds a visitor's IP address. It holds a keyed hash of it (a scrambled form that only someone holding `APP_SECRET` could try to match) with the consent record, as proof of when and how consent was given.

### Records to keep

Privacy law expects you to be able to show how you handle people's data. Keep, privately:

- the data processing agreements you accepted, with dates;
- a note of each request or complaint and when you dealt with it;
- a plan for a data leak: who decides, and whom to tell (where the GDPR applies, the regulator must be told within 72 hours).

Earlier versions of the Privacy Policy, the Terms and the consent wording are kept by the project's git history, so you do not need separate copies.

---

## 6. Sending email to the list later

**This site collects and confirms sign-ups. It does not send the newsletter or the launch announcement.** If you connect beehiiv (section 7), you write and send the newsletter in beehiiv: the site keeps beehiiv's list to the people who should receive it, and beehiiv adds its own unsubscribe link and your postal address to each issue. The rules below still apply to anything you send in any other way. The only emails it sends are the ones around signing up: the confirmation, the welcome, a note when an address that is already on the list is entered again, and the "here is your link" email from the preferences page. To write to your list you will need a mailing tool, or a later addition to this project.

Whichever way you send, these rules keep you inside what people agreed to:

1. **Only email rows whose status is `active`.** Never `pending`, never `unsubscribed`.
2. **Send each person only what they asked for.** Newsletter issues go only to rows with `newsletter` = `true`. Waitlist news (their place, the invitation when you open) goes only to rows with `waitlist` = `true`. Someone on the waitlist alone was promised exactly that and nothing else.
3. **Download a fresh list immediately before every send.** Someone who unsubscribed this morning must not receive this afternoon's email.
4. **Every email must carry** your legal name, your postal address, and that person's own unsubscribe link from the `unsubscribe_url` column. A link that only works after logging in, or a generic "write to us to unsubscribe", is not enough.
5. **One recipient per email.** Never put several subscribers in "To", "CC" or "BCC".
6. **Never import `pending` or `unsubscribed` rows into another tool,** not even "for reference". The default download leaves them out for this reason.
7. **Keep this site the single source of truth.** If your mailing tool has its own unsubscribe link and someone uses it, unsubscribe them here too (section 5), or the next download will put them back on your list.
8. **No tracking.** Switch off open tracking and click tracking in whatever tool you use, or change the Privacy Policy first. It currently promises none.
9. **Never upload the list to an advertising platform** (X, TikTok, Google, Meta) to target or match audiences. The Privacy Policy promises the list is not used that way.
10. **Subject lines must be literally true.** No invented urgency.
11. **Start small.** A new sending domain earns trust gradually. If the list is large, send the first announcement in batches over several days rather than all at once.

For whoever builds the sending: the one-click unsubscribe address for a person is their `unsubscribe_url` with `/api` in front of `/unsubscribe` (the token is the same). Send it as the headers `List-Unsubscribe: <that address>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, in addition to the visible link.

### When the community itself opens

This site and its legal pages cover a waitlist and a newsletter, nothing more. Once members can post or message each other, more is legally required before you open: new Terms that cover members' content and moderation, community guidelines, a way to report illegal content and to ask for removal of intimate images, a copyright contact, a decision on age checks, and a revised Privacy Policy. Plan this with a lawyer as its own project.

---

## 7. Saving subscribers to beehiiv

[beehiiv](https://www.beehiiv.com) is a newsletter service. You can connect it so that your newsletter list lives in beehiiv and you write and send the newsletter there, while visitors keep using this site's own sign-up card. **This is optional.** Without it, nothing changes.

### What the connection does

- When someone **confirms** their sign-up on this site (or, without confirmation emails, joins) and they ticked the newsletter box, the site adds them to your beehiiv publication. beehiiv does **not** send them a confirmation email or a welcome email: they already confirmed with you. (Only while the site runs without confirmation emails does beehiiv send its own confirmation, so that somebody always confirms the address.)
- When someone **switches the newsletter off** or **unsubscribes** on this site, the site unsubscribes them in beehiiv.
- When someone **deletes their data** on this site, the site deletes them in beehiiv as well.
- When someone **unsubscribes through beehiiv** (with the unsubscribe link at the bottom of your newsletter), the site switches their newsletter off too, and records that in their consent history. People can leave either way, and both are honoured.
- People who have not confirmed yet are never sent to beehiiv.

### What it does not do

- This site stays the record of who agreed to what. beehiiv holds a copy for sending.
- The site's own emails (confirmation, welcome, the preferences link) are still sent by Resend, as before.
- The waitlist stays on this site. Waitlist news (the invitation when you open) is not sent through beehiiv unless you choose `BEEHIIV_AUDIENCE=all` (see the warning below).
- If beehiiv is down or slow, visitors notice nothing: changes are queued and sent later, and retried automatically.

### Setting it up

1. **Verify your identity in beehiiv.** beehiiv only shows API keys and publication IDs after you complete its identity check (through Stripe). You must be the owner or an admin of the beehiiv workspace.
2. **Create an API key.** In beehiiv go to **Settings > Workspace Settings > API** and press **Create New API Key**. Give it a name such as "Website". beehiiv shows the key only once: copy it straight away. It becomes `BEEHIIV_API_KEY`. On a paid plan you can limit the key to this one publication; do that.
3. **Copy the publication ID.** On the same page, under the API keys, is the **Publication ID**. It starts with `pub_`. It becomes `BEEHIIV_PUBLICATION_ID`.
4. **Add the settings at your host** (section 3), then redeploy: `BEEHIIV_API_KEY`, `BEEHIIV_PUBLICATION_ID`, and, only if you mean it, `BEEHIIV_AUDIENCE` (leave it empty for the safe default).
5. **Tell beehiiv when people unsubscribe there.**
   - **On a paid beehiiv plan:** in beehiiv go to **Settings > Webhooks** and add an endpoint. The URL is your site's address followed by `/api/webhooks/beehiiv`, for example `https://your-domain.com/api/webhooks/beehiiv`. Select the event **Subscription Deleted** (`subscription.deleted`) and nothing else is needed. Open the endpoint's details, copy its **signing secret** (it starts with `whsec_`), and add it at your host as `BEEHIIV_WEBHOOK_SECRET`. Redeploy.
   - **On the free beehiiv plan** (no webhooks): the site finds out when its sync runs. Press **Sync now** on `/admin` before every newsletter you send, and ideally have the sync run by itself once a day (see "The scheduled sync" below).
6. **Bring in people who signed up before.** Open `/admin` and press **Sync now**. Everyone who should be in beehiiv and is not yet is added (a little at a time; press it again, or let the scheduled sync carry on).
7. **Name beehiiv in your Privacy Policy.** beehiiv receives subscribers' email addresses, so the policy must name it. The entry is already in `serviceProviders` in `src/content/legal.ts`; fill in the values marked `todo`. Accept beehiiv's data processing agreement as well (section 1, step 2). `npm run check:launch` warns if the policy and your settings disagree.
8. **Check beehiiv's own settings:** set your postal address for the publication (beehiiv prints its own New York address otherwise), make sure no beehiiv automation sends a welcome email to new subscribers, and check open and click tracking: **the Privacy Policy currently promises that your emails contain no tracking.** If beehiiv tracks opens or clicks and you cannot switch that off, the policy must be changed (with your lawyer) before your first newsletter.
9. **Test it.** Sign up on your site with your own address, tick the newsletter box and confirm. Within a minute you should appear in beehiiv as an active subscriber, and you should not get any email from beehiiv. Then switch the newsletter off on your preferences page: you should show as unsubscribed in beehiiv.

### Who is copied: `BEEHIIV_AUDIENCE`

- **`newsletter`** (the default, recommended): only people on the list who ticked the newsletter box.
- **`all`**: everyone on the list, including people who only joined the waitlist.

> **Warning about `all`.** beehiiv sends every post you publish to everyone in the publication, and it has no way to keep an active subscriber from receiving posts sent to everyone. With `all`, people who only asked for waitlist news would receive your newsletter, which they never agreed to. Only choose `all` if you will send every newsletter issue to a segment that leaves them out (a paid beehiiv feature), and change the beehiiv entry in `src/content/legal.ts` to say that everyone on the list is sent to beehiiv.

### Sending the newsletter

Write and send each issue in beehiiv. beehiiv adds its own unsubscribe link and your postal address to every issue, and when someone uses that link, the site switches their newsletter off as described above. Before each send on the free plan, press **Sync now** on `/admin` so that unsubscribes and new subscribers are up to date.

Never import a list into beehiiv by hand (for example a download from this site): the site keeps beehiiv up to date, and an import could add back people who unsubscribed.

### Watching it

The **beehiiv** section of `/admin` shows how many people are in beehiiv out of those who should be, changes waiting to be sent, changes that keep failing with the reason beehiiv gave, and when the site last checked with beehiiv. The **Sync now** button is there too. The list download has a `beehiiv_state` column.

**Deletions that keep failing.** When someone deletes their data, their address is removed from this site at once, except for one queued "delete from beehiiv" entry, which stays until beehiiv confirms the deletion. If the overview says deletions are failing, fix the cause (for example a wrong or revoked API key), or delete those people by hand in beehiiv and press Sync now. This is the only case in which an erased person's address remains in your database.

### The scheduled sync

The sync can be run by any scheduler that can send a web request, for example a daily cron job on your host or a cron service. It sends a `POST` to `/api/admin/sync` with your admin password:

```bash
curl -fsS -X POST -u "owner:YOUR_ADMIN_PASSWORD" https://your-domain.com/api/admin/sync
```

The answer is a short summary in JSON, without any email addresses. Each run sends up to 10 queued changes and checks up to 10 subscribers with beehiiv, staying well under beehiiv's free-plan limit of 30 requests a minute. Keep the password out of anything public: store it in your scheduler's secret settings.

---

## 8. Changing things

Changes to the files below go live when they are pushed to GitHub and the site is deployed again. Vercel does that by itself after every push.

| What | Where |
| --- | --- |
| Site name, tagline, description, menu and footer | `src/content/site.ts` |
| Channel links (X, YouTube, TikTok) | `socials` in `src/content/site.ts` |
| Home page text, and the other words on the sign-up card | `src/content/home.ts` |
| Text of the About, Channels, Newsletter and Contact pages | `src/content/pages.ts` |
| Your details, minimum age, retention, providers | `src/content/legal.ts` |
| Wording on the sign-up card that people agree to | `consent` in `src/content/legal.ts` (see below) |
| Privacy Policy and Terms | `src/app/privacy/` and `src/app/terms/` |
| The emails | `src/lib/email/templates.ts` |
| The photograph behind the sign-up card | the image files in `public/images/signup-panel/`, listed in `src/components/SignupPanel.tsx` |
| Colours, spacing, type sizes | the design tokens at the top of `src/app/globals.css` |
| Fonts | `src/app/layout.tsx`, with the font files in `src/app/fonts/` |

The page texts are drafts for you to edit. Keep them to what is true today: no launch date, price or number that is not decided.

### Consent wording

The sentences in `consent` (in `src/content/legal.ts`) are what people agree to when they sign up. The site stores, with every sign-up, which version of that wording the person saw and the exact sentences. That record is your proof of consent.

**The rule: whenever you change any wording in `consent`, also change `CONSENT_VERSION`** a few lines above it, for example from `"2026-12-19.2"` to the date of the change. Otherwise new sign-ups would be recorded as agreeing to the old text.

Two more things to keep true:

- The waitlist sentence is a promise about which emails a waitlist member receives. Do not send them anything else.
- The newsletter box must stay optional, unticked and separate from the Terms.

When you change the Privacy Policy or the Terms, also update the dates in `legalDocuments` in the same file. They are shown at the top of each document.

### What to keep as it is

The site sets no cookies and loads nothing from other websites: no analytics, no embedded content, no third-party scripts, and the fonts and the photograph are served from the site itself. That is why it needs no cookie banner. Adding any of these (a YouTube embed, an analytics script, a chat widget) changes what the Privacy Policy has to say and may require a consent banner. Decide that with your lawyer before adding one.

If you replace the photograph, use one you have the right to publish, and keep the file names or update them in `src/components/SignupPanel.tsx`.

---

## 9. For developers

### Requirements and scripts

Node.js 20.9 or newer and npm. The stack is Next.js 16 (App Router, Cache Components enabled), React 19, TypeScript, Postgres through `pg`, and Vitest.

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run build` / `npm start` | Production build, and serving it |
| `npm run lint` | ESLint |
| `npm run typecheck` | `next typegen`, then `tsc --noEmit` |
| `npm test` / `npm run test:watch` | Vitest, once or in watch mode |
| `npm run check:launch` | The owner's pre-launch checklist (`scripts/launch-check.mjs`); exits 1 while something blocks the launch |

Before finishing a change: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

`AGENTS.md` has the house rules. The important one: this Next.js version differs from older ones, so read the bundled docs in `node_modules/next/dist/docs/` before using a framework API. With Cache Components on, anything in a page that reads the request, the database, the clock or randomness must sit inside `<Suspense>`, and `export const dynamic` / `runtime` / `revalidate` are not supported.

### Local development

```bash
npm install
npm run dev
```

No settings are needed. Outside production the app fills the gaps itself, and keeps everything it creates in `.data/` (git-ignored):

- **Database:** an embedded Postgres (PGlite) stored in `.data/pglite`. Set `DATABASE_URL` in `.env.local` to use a real server instead.
- **Email:** nothing is sent. Each message is printed in the terminal and written, HTML included, as a JSON file to `.data/outbox/`. The confirm and manage links you need for clicking through a flow are in there.
- **Secret:** generated on first use and kept in `.data/dev-secret`, so links from earlier runs keep working.
- **Site address:** `http://localhost:3000` (or `PORT`).

To start from scratch, stop the dev server and delete `.data/`. Setting `RESEND_API_KEY` and `EMAIL_FROM` locally sends real email.

In production none of these fallbacks exist: PGlite is a dev dependency and is excluded from the production bundle, and without `APP_SECRET` the sign-up API answers `503 unavailable`.

### Project structure

```
src/content/          Brand facts, page copy, consent wording, operator details (todo() values)
src/app/              Pages, layout and styles (App Router)
src/app/api/          Thin route handlers over the library code
src/app/admin/        The owner's overview (a route handler, not a page)
src/components/       UI components, including the sign-up card
public/images/        The photograph behind the sign-up card
src/lib/config.ts     Reads the environment variables
src/lib/db/           Database access: pg in production, PGlite in development and tests; the schema
src/lib/waitlist/     Sign-up, confirmation, preferences, unsubscribe, erasure, export
                      (contract.ts is shared with the browser)
src/lib/email/        Templates (pure functions) and senders (Resend, console, in-memory)
src/lib/newsletter/   The optional beehiiv connection: API client, sync queue, Svix webhook check
src/lib/tokens.ts     Signed links and IP hashing
scripts/              launch-check.mjs
tests/                Vitest suites and helpers
next.config.ts        Security headers, including the Content-Security-Policy
```

API routes:

| Route | Purpose |
| --- | --- |
| `POST /api/waitlist` | The sign-up form. JSON in, JSON out; a plain HTML form post gets a redirect to `/thanks`. |
| `POST /api/confirm` | The button on `/confirm`. |
| `POST /api/preferences` | Saves the two choices on `/preferences`. |
| `POST /api/preferences/link` | "Email me my link". Answers the same for every address. |
| `POST /api/unsubscribe` | With the token in the query string: the mail providers' one-click unsubscribe (RFC 8058), answered with a plain status and never a redirect. With the token as a form field: the button on `/unsubscribe`, answered with a redirect back to that page. |
| `GET /api/unsubscribe` | Redirects to the `/unsubscribe` page. A GET never changes anything. |
| `POST /api/erase` | "Delete my data" on `/preferences`. |
| `GET /api/admin/export` | The CSV, behind HTTP Basic auth with `ADMIN_PASSWORD`. `?include=all` adds pending and unsubscribed rows. |
| `GET /admin` | The owner's overview, behind the same password. Counts only, no addresses. |
| `POST /api/admin/sync` | The beehiiv "Sync now" (form post: HTML answer; anything else: JSON). Same password; 404 without `ADMIN_PASSWORD`. |
| `POST /api/webhooks/beehiiv` | beehiiv's `subscription.deleted` webhook, Svix-signed. 404 unless the beehiiv connection and `BEEHIIV_WEBHOOK_SECRET` are set. |

There is no migration tool. `src/lib/db/schema.ts` holds idempotent statements that run once per process; to change the schema, append a statement such as `alter table ... add column if not exists ...` and never edit one that has shipped.

### How consent records work

`coah_subscribers` holds one row per address with its current state: `status`, `verified`, the `waitlist` and `newsletter` choices, the `consent_version` agreed to, and timestamps. `coah_consent_events` is the append-only history behind that state. Each event records what happened (a sign-up request, a confirmation, a preference change, an unsubscribe), when, under which consent version, and a JSON detail holding the choices made, the exact sentences shown on the card, where the form was submitted, a keyed hash of the IP address (never the address itself) and the browser's user agent. The form sends the consent version it displayed, and the server rejects a sign-up whose version is not the current one, so a record can never claim a wording the visitor did not see. A new request for an address that is already active changes nothing about the recorded consent until its owner confirms it. Deleting a subscriber deletes their events with them.

### How the beehiiv sync works

`src/lib/newsletter/sync.ts`. Every state change in the waitlist service that changes whether a subscriber belongs in beehiiv (`status = 'active'`, plus `newsletter` under audience `newsletter`) writes a row to `coah_beehiiv_jobs` in the same transaction: `subscribe`, `unsubscribe` or, on erasure, `delete`. There is at most one delete and one other job per address; a newer intent replaces the older one, a delete replaces the other job and is never replaced, and a job queued after a delete waits for it. After the request commits, the job gets one attempt (in `after()`); failures are retried with backoff (1 min, 5 min, 30 min, 2 h, then every 6 h) on later sign-ups (2 jobs each) and by `POST /api/admin/sync` (10 jobs). All calls share a limit of 20 a minute (`coah_rate_limits`), and a 429's `Retry-After` pauses every instance. A finished job is deleted; a job replaced while it ran is kept (`revision`).

`reactivate_existing: true` is only sent for a recorded opt-in by the address owner (a confirmation click, or switching on with the manage link), and only within 24 hours of it, never by the backfill or for a single opt-in sign-up. `double_opt_override` is `off` for verified addresses and `on` for unverified ones; `send_welcome_email` is always false. Opt-outs from beehiiv (webhook, reconciliation, or a create that finds the address inactive) switch the newsletter off locally (under audience `all`: unsubscribe from everything) with a consent event whose `detail.method` is `beehiiv`, drop any queued subscribe, and send nothing back. Webhook deliveries are verified over the raw body (HMAC-SHA256 of `id.timestamp.body`, any `v1,` entry, 5-minute tolerance, constant-time comparison) and de-duplicated by `svix-id` for 7 days (`coah_webhook_deliveries`). `coah_subscribers.beehiiv_state`, `beehiiv_subscription_id` and `beehiiv_synced_at` hold what beehiiv last confirmed.

### How tokens work

Emailed links carry a stateless signed token: `base64url(JSON payload) + "." + base64url(HMAC-SHA256)`, with a signing key derived from `APP_SECRET` (a second, separately derived key hashes IP addresses). No link ever contains an email address. A **confirm** token holds the subscriber id, a nonce and an expiry (`retention.confirmationLinkDays`); the nonce must match the one stored on the row and is cleared on confirmation, which makes the link single-use, and repeated sign-ups reuse an outstanding nonce so that an earlier email keeps working. A **manage** token holds only the subscriber id and never expires, because unsubscribe links in old emails must keep working; it opens the preferences and unsubscribe pages and authorises the one-click unsubscribe and erasure. Opening a link never changes anything: mail scanners follow links, so every state change is a POST from a button on the page. There is no key rotation, which is why changing `APP_SECRET` invalidates every link already sent.

### Abuse limits

Sign-ups are limited to 10 per hour per IP address and "email me my link" requests to 5 per hour; each address receives at most one email a minute and five in 24 hours, whatever the kind, and the "you're already on the list" note at most once a day. Wrong admin passwords are limited to 10 per 15 minutes per IP address. The client address is taken from `X-Forwarded-For` (first hop) or `X-Real-IP`, so the app must run behind a proxy that sets these itself (Vercel does). A hidden honeypot field catches simple bots, and the form answers the same whether or not an address is already on the list.

### Testing

```bash
npm test
```

The suites run in Node against an in-memory PGlite, one database per test file, so no setup is needed. To run the same tests against a real Postgres server, pass a throwaway database on the command line:

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/coah_test npm test
```

Each test file then creates its own schema on that server and drops it afterwards; one test that only makes sense on a real server is skipped without it. `TEST_DATABASE_URL` is read from the process environment only, not from `.env` files.

Before the first real newsletter goes out through any sender, send one message to a Gmail mailbox, open "Show original" and check that the `DKIM-Signature` passes for your domain and that its `h=` list includes `list-unsubscribe` and `list-unsubscribe-post`; mailbox providers only offer one-click unsubscribe when those headers are signed.
