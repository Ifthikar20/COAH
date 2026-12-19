/**
 * The emails the site sends, as pure functions: same input, same output.
 * No I/O, no environment access and no clock.
 *
 * Each email is written once as a `Letter` (heading, paragraphs, at most one
 * button, footer) and rendered from that to both HTML and plain text, so the
 * two parts cannot drift apart. All HTML escaping happens in the HTML renderer.
 *
 * The emails are typography only: no images, no remote fonts or stylesheets,
 * no tracking.
 *
 * Every email ends with the same footer: who is sending it (with the postal
 * address and contact email once the owner has filled them in), the Privacy
 * Policy, why the recipient got it and, for subscribers, how to stop.
 */

import { isTodo, operator } from "@/content/legal";
import { site, socials } from "@/content/site";
import { escapeHtml } from "@/lib/html";
import type {
  ConfirmationEmailInput,
  EmailContent,
  ManageLinkEmailInput,
  SubscriberEmailInput,
} from "./types";

type Link = { label: string; url: string };

type Block =
  | { kind: "text"; text: string }
  /** A short bulleted list. */
  | { kind: "list"; items: string[] }
  /** The email's one primary action: a button, with the URL repeated as text. */
  | { kind: "action"; link: Link }
  /** Secondary links, one per line. */
  | { kind: "links"; links: Link[] };

type Letter = {
  subject: string;
  /** The preview line inbox lists show after the subject. Hidden in the email itself. */
  preheader: string;
  heading: string;
  blocks: Block[];
  /** Why the recipient got this email. */
  reason: string;
  privacyUrl: string;
  /** Unsubscribe and preference links. Empty for recipients who are not subscribed. */
  footerLinks: Link[];
};

const text = (value: string): Block => ({ kind: "text", text: value });
const list = (items: string[]): Block => ({ kind: "list", items });
const action = (label: string, url: string): Block => ({ kind: "action", link: { label, url } });
const links = (...items: Link[]): Block => ({ kind: "links", links: items });

/* ------------------------------------------------------------------ sender */

/** Operator details the owner has not filled in yet must never reach an inbox. */
const filledIn = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === "" || isTodo(trimmed) ? null : trimmed;
};

const brand = site.name;
const wordmark = `[${site.shortName}]`;

/**
 * Who is sending the email: the brand, then the legal name, the postal address
 * and the contact email, each once the owner has provided it.
 */
const legalName = filledIn(operator.legalName);
const contactEmail = filledIn(operator.contactEmail);
const identityLines = [
  operator.brandName,
  // A sole operator may trade under the brand name itself; it is not printed twice.
  ...(legalName && legalName !== operator.brandName ? [legalName] : []),
  ...(filledIn(operator.postalAddress) ?? "").split(/\s*\n\s*/).filter(Boolean),
  ...(contactEmail ? [contactEmail] : []),
];

const privacyLink = (url: string): Link => ({ label: "Privacy Policy", url });

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * "19 December 2026, 09:05 UTC". Built by hand from the UTC parts, so the
 * result does not depend on the locale or time zone of the server.
 */
function formatUtc(date: Date): string {
  const twoDigits = (value: number): string => String(value).padStart(2, "0");
  return (
    `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ` +
    `${twoDigits(date.getUTCHours())}:${twoDigits(date.getUTCMinutes())} UTC`
  );
}

const daysText = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;

/* -------------------------------------------------------------------- HTML */

/*
 * The light palette is written inline on every element so it survives clients
 * that drop <style>. The dark palette lives in HEAD_STYLES and reaches the
 * elements through the class names `paper`, `ink`, `muted`, `rule`, `button`.
 */
const PAPER = "#ffffff";
const INK = "#0a0a0a";
const MUTED = "#6b6b6b";
const RULE = "#e0e0e0";

/** Single quotes only: this is placed inside double-quoted style attributes. */
const FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const BODY_TYPE = `${FONT}font-size:16px;line-height:26px;`;
const SMALL_TYPE = `${FONT}font-size:13px;line-height:20px;`;

/**
 * Progressive enhancement: the email reads fine where <style> is ignored.
 * Two blocks because some clients throw away a whole block when it holds a
 * rule they do not support, and the mobile tweaks should survive that.
 */
const HEAD_STYLES = `<style>
@media (max-width:480px){
.gutter{padding:28px 20px 40px !important}
.button{display:block !important;text-align:center !important}
}
</style>
<style>
:root{color-scheme:light dark}
@media (prefers-color-scheme:dark){
.paper{background-color:#0a0a0a !important}
.ink{color:#f5f5f5 !important}
.muted{color:#a3a3a3 !important}
.rule{border-color:#2e2e2e !important}
.button{background-color:#f5f5f5 !important;color:#0a0a0a !important}
}
</style>`;

/** One block per table row: cell padding is the only spacing every mail client agrees on. */
const row = (padding: string, content: string): string =>
  `<tr><td align="left" style="padding:${padding};">${content}</td></tr>`;

const paragraph = (content: string): string =>
  `<p class="ink" style="margin:0;${BODY_TYPE}color:${INK};">${content}</p>`;

const smallParagraph = (content: string, margin = "0"): string =>
  `<p class="muted" style="margin:${margin};${SMALL_TYPE}color:${MUTED};">${content}</p>`;

/** The logo as live text: thin brackets around the letters, as in the drawn mark. */
function wordmarkHtml(): string {
  const bracket = (character: string) => `<span style="font-weight:300;">${character}</span>`;
  return (
    `<div class="ink" role="img" aria-label="${escapeHtml(brand)}" style="${FONT}font-size:20px;` +
    `line-height:28px;font-weight:600;letter-spacing:0.18em;color:${INK};">` +
    `${bracket("[")}${escapeHtml(site.shortName)}${bracket("]")}</div>`
  );
}

/**
 * A padded link. Outlook on Windows ignores padding on links, so the
 * conditional comments give it the same shape with text instead: an em space
 * stretched to the horizontal padding (175% = 1.75em) on each side, raised by
 * the total vertical padding (150%), with the label raised by half of that.
 */
function buttonHtml({ label, url }: Link): string {
  return (
    `<a href="${escapeHtml(url)}" class="button" style="display:inline-block;` +
    `background-color:${INK};color:${PAPER};${FONT}font-size:16px;line-height:24px;` +
    `font-weight:600;text-decoration:none;padding:0.75em 1.75em;border-radius:6px;` +
    `mso-padding-alt:0;text-underline-color:${INK};">` +
    `<!--[if mso]><i style="mso-font-width:175%;mso-text-raise:150%;" hidden>&emsp;</i>` +
    `<span style="mso-text-raise:75%;"><![endif]-->${escapeHtml(label)}` +
    `<!--[if mso]></span><i style="mso-font-width:175%;" hidden>&emsp;&#8203;</i><![endif]--></a>`
  );
}

const underlinedLink = ({ label, url }: Link, tone: "ink" | "muted"): string =>
  `<a href="${escapeHtml(url)}" class="${tone}" style="color:${tone === "ink" ? INK : MUTED};` +
  `text-decoration:underline;">${escapeHtml(label)}</a>`;

/**
 * A list as a two-column table (bullet, text): mail clients disagree about the
 * indentation of <ul>, and this keeps wrapped lines aligned everywhere.
 */
function listHtml(items: string[]): string {
  const cell = (padding: string, content: string): string =>
    `<td class="ink" align="left" valign="top" style="padding:${padding};${BODY_TYPE}color:${INK};">${content}</td>`;
  const rows = items.map(
    (item) => `<tr>${cell("0 10px 0 0", "&bull;")}${cell("0", escapeHtml(item))}</tr>`,
  );
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0">\n${rows.join("\n")}\n</table>`;
}

function blockHtml(block: Block): string {
  switch (block.kind) {
    case "text":
      return row("0 0 16px", paragraph(escapeHtml(block.text)));
    case "list":
      return row("0 0 16px", listHtml(block.items));
    case "action":
      // The URL is repeated as plain text, not as a second link, so it still
      // works where styles are stripped and always shows where the button goes.
      return [
        row("12px 0 12px", buttonHtml(block.link)),
        row(
          "0 0 28px",
          `${smallParagraph("Or copy this link into your browser:")}\n` +
            `<p class="muted" style="margin:0;${SMALL_TYPE}color:${MUTED};word-break:break-all;">` +
            `${escapeHtml(block.link.url)}</p>`,
        ),
      ].join("\n");
    case "links":
      return row(
        "0 0 16px",
        block.links.map((link) => paragraph(underlinedLink(link, "ink"))).join(""),
      );
  }
}

function footerHtml(letter: Letter): string {
  const subscriberLinks = letter.footerLinks
    .map((link) => underlinedLink(link, "muted"))
    .join("\n&nbsp;&middot;&nbsp;\n");
  return [
    // A spacer row, because a margin above a bordered cell is not reliable across
    // clients. Outlook sizes the row by its text, hence the matching font size.
    `<tr><td height="16" style="height:16px;font-size:16px;line-height:16px;">&nbsp;</td></tr>`,
    `<tr><td class="rule" align="left" style="padding:24px 0 0;border-top:1px solid ${RULE};">`,
    smallParagraph(
      [
        ...identityLines.map(escapeHtml),
        underlinedLink(privacyLink(letter.privacyUrl), "muted"),
      ].join("<br>"),
    ),
    smallParagraph(escapeHtml(letter.reason), "12px 0 0"),
    ...(subscriberLinks ? [smallParagraph(subscriberLinks, "12px 0 0")] : []),
    `</td></tr>`,
  ].join("\n");
}

function renderHtml(letter: Letter): string {
  const rows = [
    row("0 0 40px", wordmarkHtml()),
    row(
      "0 0 20px",
      `<h1 class="ink" style="margin:0;${FONT}font-size:28px;line-height:34px;font-weight:600;` +
        `letter-spacing:-0.02em;color:${INK};">${escapeHtml(letter.heading)}</h1>`,
    ),
    ...letter.blocks.map(blockHtml),
    footerHtml(letter),
  ];
  // The inner table is fluid up to 560px. Outlook on Windows does not know
  // max-width, so it gets a fixed-width table through the conditional comments.
  // `lang` is repeated on the outer table because webmail discards <html>.
  // format-detection keeps iOS from turning the postal address into a blue link.
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<title>${escapeHtml(letter.subject)}</title>
${HEAD_STYLES}
</head>
<body class="paper" style="margin:0;padding:0;background-color:${PAPER};-webkit-text-size-adjust:100%;text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;mso-hide:all;">${escapeHtml(letter.preheader)}</div>
<table role="presentation" lang="en" class="paper" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;background-color:${PAPER};">
<tr><td class="gutter" align="center" style="padding:40px 24px 48px;">
<!--[if mso]><table role="presentation" align="center" width="560" border="0" cellpadding="0" cellspacing="0" style="width:560px;"><tr><td><![endif]-->
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;margin:0 auto;">
${rows.join("\n")}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
`;
}

/* -------------------------------------------------------------- plain text */

const TEXT_WIDTH = 68;

/**
 * Hard-wraps a paragraph: plain-text mail is often shown without reflowing.
 * Lines after the first start with `hangingIndent` (used for list items).
 */
function wrap(paragraphText: string, hangingIndent = ""): string {
  const lines: string[] = [];
  let line = "";
  for (const word of paragraphText.split(" ")) {
    if (line && line.length + 1 + word.length > TEXT_WIDTH) {
      lines.push(line);
      line = `${hangingIndent}${word}`;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

/** A URL always gets a line of its own, so it is never wrapped or glued to punctuation. */
const linkText = ({ label, url }: Link): string => `${label}:\n${url}`;

function blockText(block: Block): string {
  switch (block.kind) {
    case "text":
      return wrap(block.text);
    case "list":
      return block.items.map((item) => wrap(`- ${item}`, "  ")).join("\n");
    case "action":
      return linkText(block.link);
    case "links":
      return block.links.map(linkText).join("\n\n");
  }
}

function renderText(letter: Letter): string {
  const sections = [
    wordmark,
    letter.heading,
    ...letter.blocks.map(blockText),
    ["--", ...identityLines].join("\n"),
    linkText(privacyLink(letter.privacyUrl)),
    wrap(letter.reason),
    ...letter.footerLinks.map(linkText),
  ];
  return `${sections.join("\n\n")}\n`;
}

const render = (letter: Letter): EmailContent => ({
  subject: letter.subject,
  html: renderHtml(letter),
  text: renderText(letter),
});

/* -------------------------------------------------------------- the emails */

/** Unsubscribe first: it is the link a recipient must always be able to find. */
const subscriberLinks = (input: ManageLinkEmailInput): Link[] => [
  { label: "Unsubscribe", url: input.unsubscribeUrl },
  { label: "Email preferences", url: input.manageUrl },
];

/**
 * Asks the owner of an address to confirm a sign-up or a change to what they
 * receive. The recipient may not be the person who typed the address and has
 * not agreed to anything yet, so this email carries nothing promotional: in
 * some countries a confirmation email with advertising counts as unsolicited
 * marketing. It says where and when the address was entered, repeats exactly
 * what confirming agrees to, and gives someone who never asked for it a way to
 * take the address off our records straight away.
 */
export function confirmationEmail(input: ConfirmationEmailInput): EmailContent {
  const expiry = daysText(input.expiresInDays);
  const entered = `at ${input.siteHost} on ${formatUtc(input.requestedAt)}`;
  const agreement: Block[] = [
    text("By confirming, you agree that we may email you:"),
    list([
      `about the waitlist: your place, and your invitation when ${brand} opens`,
      ...(input.newsletter ? [`the ${brand} newsletter, once it starts`] : []),
    ]),
    text(
      "You can unsubscribe or have your data deleted at any time; every email we send has a link for that.",
    ),
  ];
  const notYou = "If this wasn't you, you don't need to do anything.";

  if (input.reason === "update") {
    return render({
      subject: `Confirm the change to your ${brand} emails`,
      preheader:
        "Please confirm the change to what you receive. If this wasn't you, you don't need to do anything.",
      heading: "Confirm the change",
      blocks: [
        text(
          `This email address already receives emails from ${brand}. It was entered ${entered} to change what it receives.`,
        ),
        text("If that was you, please confirm the change:"),
        action("Confirm the change", input.confirmUrl),
        ...agreement,
        text(`${notYou} The link expires in ${expiry} and nothing will change.`),
      ],
      reason: `You received this email because a change to what this address receives was requested at ${input.siteHost}.`,
      privacyUrl: input.privacyUrl,
      footerLinks: subscriberLinks({ ...input, unsubscribeUrl: input.removeUrl }),
    });
  }

  // Only a sign-up we hold nothing else about is deleted when it is ignored.
  // Promising that to someone whose earlier opt-out we keep would be untrue.
  const ifIgnored =
    input.deletedAfterDays === null
      ? `${notYou} The link expires in ${expiry} and nothing will change. To stop emails to this address or have its data deleted:`
      : `${notYou} The link expires in ${expiry}, and an address that is never confirmed is deleted after ${daysText(input.deletedAfterDays)}. To remove it right now:`;

  return render({
    subject: `Confirm your email for ${brand}`,
    preheader:
      "Please confirm that this address is yours. If this wasn't you, you don't need to do anything.",
    heading: "Confirm your email",
    blocks: [
      text(
        `This email address was entered ${entered} to join the ${brand} waitlist` +
          (input.newsletter ? ` and to receive the ${brand} newsletter.` : "."),
      ),
      text("If that was you, please confirm:"),
      action("Confirm my email", input.confirmUrl),
      ...agreement,
      text(ifIgnored),
      links({ label: "Remove this address", url: input.removeUrl }),
    ],
    reason: `You received this email because this address was entered in the waitlist form at ${input.siteHost}. You are not subscribed to anything unless you confirm.`,
    privacyUrl: input.privacyUrl,
    footerLinks: [],
  });
}

/**
 * The receipt sent right after a successful confirmation: a record of what
 * the person signed up for and the link to change it, which a waitlist-only
 * member would otherwise not get until the community opens.
 */
export function welcomeEmail(input: SubscriberEmailInput): EmailContent {
  // Channels without a URL are not live yet and are left out.
  const channels = socials.flatMap(({ label, handle, url }) =>
    url ? [{ label: handle ? `${label} (${handle})` : label, url }] : [],
  );
  const whereToFindUs: Block[] =
    channels.length > 0
      ? [text("In the meantime, you can find us here:"), links(...channels)]
      : [];

  return render({
    subject: `You're on the ${brand} waitlist`,
    preheader: "Your email is confirmed. Here's a record of what you signed up for.",
    heading: "You're on the waitlist.",
    blocks: [
      text("Thanks, your email is confirmed."),
      text("What you signed up for:"),
      list([
        `Waitlist: yes. We'll email your invitation when ${brand} opens.`,
        input.newsletter
          ? "Newsletter: yes. The first issue arrives when it starts."
          : "Newsletter: no.",
      ]),
      text("Change your choices or delete your data any time:"),
      links({ label: "Open email preferences", url: input.manageUrl }),
      ...whereToFindUs,
    ],
    reason: `You received this email because you confirmed this address for the ${brand} waitlist.`,
    privacyUrl: input.privacyUrl,
    footerLinks: subscriberLinks(input),
  });
}

/**
 * Sent when the sign-up form is submitted with an address that is already
 * confirmed. The site answers every sign-up the same way so that it never
 * reveals who is on the list; this email is how the owner of the address
 * learns that nothing was added or changed.
 */
export function alreadySubscribedEmail(input: SubscriberEmailInput): EmailContent {
  return render({
    subject: `You're already on the ${brand} waitlist`,
    preheader: "Nothing has changed, and there's nothing you need to do.",
    heading: "You're already on the list.",
    blocks: [
      text(
        `This address is already on the ${brand} waitlist. Nothing has changed.` +
          (input.newsletter ? " You're still signed up for the newsletter too." : ""),
      ),
      text(
        "If you'd like to check or change what you receive, you can do that in your email preferences.",
      ),
      action("Open email preferences", input.manageUrl),
      text(
        "We're sending this because the address was just entered in our waitlist form again. If that wasn't you, you don't need to do anything.",
      ),
    ],
    reason: `You received this email because this address was entered in the ${brand} waitlist form.`,
    privacyUrl: input.privacyUrl,
    footerLinks: subscriberLinks(input),
  });
}

/** Sent when someone asks on the site for a link to their email preferences. */
export function manageLinkEmail(input: ManageLinkEmailInput): EmailContent {
  return render({
    subject: `Manage your ${brand} email preferences`,
    preheader: `Your link to check or change what you receive from ${brand}.`,
    heading: "Manage your email preferences",
    blocks: [
      text(
        "Here's the link you asked for. It opens your email preferences, where you can check or change what you receive, or delete your data.",
      ),
      action("Open email preferences", input.manageUrl),
      text("If you didn't ask for this link, you can ignore this email. Nothing has changed."),
    ],
    reason: `You received this email because a link to manage email preferences was requested for this address on the ${brand} website.`,
    privacyUrl: input.privacyUrl,
    footerLinks: subscriberLinks(input),
  });
}
