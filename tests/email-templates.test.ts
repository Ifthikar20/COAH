import { afterEach, describe, expect, it, vi } from "vitest";
import { operator } from "@/content/legal";
import { site, socials, type SocialChannel } from "@/content/site";
import {
  alreadySubscribedEmail,
  confirmationEmail,
  manageLinkEmail,
  welcomeEmail,
} from "@/lib/email/templates";
import type { ConfirmationEmailInput, EmailContent } from "@/lib/email/types";

// Each token URL carries an "&", so the tests see it escaped in HTML and left alone in plain text.
const confirmUrl = "https://coah.example/confirm?token=c0nf1rm-t0ken&v=1";
const manageUrl = "https://coah.example/preferences?token=m4nage-t0ken&v=1";
const unsubscribeUrl = "https://coah.example/unsubscribe?token=uns0b-t0ken&v=1";
const privacyUrl = "https://coah.example/privacy";
const subscriber = { manageUrl, unsubscribeUrl, privacyUrl };

/** A single-digit day and hour, to see the date written out and the time padded. */
const requestedAt = new Date("2026-12-09T08:05:59.000Z");
const requestedAtText = "9 December 2026, 08:05 UTC";
const confirmation = {
  confirmUrl,
  removeUrl: unsubscribeUrl,
  requestedAt,
  siteHost: "coah.example",
  privacyUrl,
  expiresInDays: 7,
};
const signupInput = (
  newsletter: boolean,
  overrides: { expiresInDays?: number; deletedAfterDays?: number | null } = {},
): Extract<ConfirmationEmailInput, { reason: "signup" }> => ({
  ...confirmation,
  newsletter,
  reason: "signup",
  deletedAfterDays: 14,
  ...overrides,
});
const updateInput = (
  newsletter: boolean,
): Extract<ConfirmationEmailInput, { reason: "update" }> => ({
  ...confirmation,
  newsletter,
  reason: "update",
  manageUrl,
});

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const unescapeHtml = (value: string): string =>
  value
    // A list item starts with a bullet in HTML and with a hyphen in plain text.
    .replace(/&bull;/g, "-")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/** The decoded href of every link in an HTML part, in document order. */
const hrefs = (html: string): string[] =>
  [...html.matchAll(/<a\s[^>]*?href="([^"]*)"/g)].map((match) => unescapeHtml(match[1]));

/** Every URL printed in a plain-text part, in document order. */
const urlsIn = (text: string): string[] => text.match(/https?:\/\/\S+/g) ?? [];

/** Hard-wrapped text as one line, to compare sentences wherever the line breaks fall. */
const unwrap = (text: string): string => text.replace(/\s+/g, " ");

// Read from the site content, so these tests keep following it when a channel goes live.
const liveChannelUrls = socials.flatMap((channel) => (channel.url ? [channel.url] : []));
const upcomingChannels = socials.filter((channel) => channel.url === null);

type Case = {
  name: string;
  email: EmailContent;
  /** The URLs passed to the template. */
  urls: string[];
  /** Left out for emails that take no newsletter flag. */
  newsletter?: boolean;
  /** The receipt states the newsletter choice either way ("Newsletter: no."). */
  statesNewsletterChoice?: boolean;
};

const signupCases: Case[] = [false, true].map((newsletter) => ({
  name: `confirmation (signup${newsletter ? ", newsletter" : ""})`,
  email: confirmationEmail(signupInput(newsletter)),
  urls: [confirmUrl, unsubscribeUrl, privacyUrl],
  newsletter,
}));

const updateCases: Case[] = [false, true].map((newsletter) => ({
  name: `confirmation (update${newsletter ? ", newsletter" : ""})`,
  email: confirmationEmail(updateInput(newsletter)),
  urls: [confirmUrl, unsubscribeUrl, manageUrl, privacyUrl],
  newsletter,
}));

const confirmationCases = [...signupCases, ...updateCases];

const subscriberCases: Case[] = [
  ...[false, true].flatMap((newsletter) => [
    {
      name: `welcome${newsletter ? " (newsletter)" : ""}`,
      email: welcomeEmail({ ...subscriber, newsletter }),
      urls: [manageUrl, unsubscribeUrl, privacyUrl],
      newsletter,
      statesNewsletterChoice: true,
    },
    {
      name: `already subscribed${newsletter ? " (newsletter)" : ""}`,
      email: alreadySubscribedEmail({ ...subscriber, newsletter }),
      urls: [manageUrl, unsubscribeUrl, privacyUrl],
      newsletter,
    },
  ]),
  {
    name: "manage link",
    email: manageLinkEmail(subscriber),
    urls: [manageUrl, unsubscribeUrl, privacyUrl],
  },
];

const allCases = [...confirmationCases, ...subscriberCases];

describe.each(allCases)("$name", ({ email, urls, newsletter, statesNewsletterChoice }) => {
  it("has a subject, an HTML part and a plain-text part", () => {
    expect(email.subject.trim()).not.toBe("");
    expect(email.html.trim()).not.toBe("");
    expect(email.text.trim()).not.toBe("");
  });

  it("keeps the subject under 60 characters and on one line", () => {
    expect(email.subject.length).toBeLessThan(60);
    expect(email.subject).not.toMatch(/[\r\n]/);
  });

  it("links every URL in the HTML part and prints it in the text part", () => {
    for (const url of urls) {
      expect(email.html).toContain(`href="${escapeHtml(url)}"`);
      expect(hrefs(email.html)).toContain(url);
      expect(email.text).toContain(url);
    }
  });

  it("gives every URL in the text part a line of its own", () => {
    const lines = email.text.split("\n");
    for (const url of [...urls, ...urlsIn(email.text)]) {
      expect(lines).toContain(url);
    }
  });

  it("has no images, scripts, remote resources or tracking", () => {
    expect(email.html).not.toMatch(/<img/i);
    expect(email.html).not.toMatch(
      /<(script|link|iframe|object|embed|picture|svg|video|audio|base|form)\b/i,
    );
    expect(email.html).not.toMatch(/\b(src|srcset|background)\s*=/i);
    expect(email.html).not.toMatch(/url\(|@import|@font-face/i);
    expect(email.html).not.toContain("http://");
    expect(email.text).not.toContain("http://");
  });

  it("links only to the URLs it was given and to the live channels, unchanged", () => {
    const allowed = [...urls, ...liveChannelUrls];
    for (const href of hrefs(email.html)) expect(allowed).toContain(href);
    for (const url of urlsIn(email.text)) expect(allowed).toContain(url);
  });

  it("never prints an unfilled placeholder or a stray value", () => {
    for (const part of [email.subject, email.html, email.text]) {
      expect(part).not.toContain("[[TODO");
      expect(part).not.toContain("TODO:");
      expect(part).not.toMatch(/undefined|null|NaN|\[object/);
    }
  });

  it("is a complete HTML document that mail clients can lay out", () => {
    expect(email.html.startsWith('<!DOCTYPE html>\n<html lang="en">\n')).toBe(true);
    expect(email.html.trimEnd().endsWith("</html>")).toBe(true);
    expect(email.html).toContain('<meta charset="utf-8">');
    expect(email.html).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
    );
    expect(email.html).toContain(`<title>${escapeHtml(email.subject)}</title>`);

    const tables = email.html.match(/<table\b[^>]*>/g) ?? [];
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) expect(table).toContain('role="presentation"');
    expect(email.html).toContain("max-width:560px");

    // Every element that opens also closes.
    for (const tag of ["table", "tr", "td", "p", "a", "h1", "div", "span", "style", "body"]) {
      const opened = email.html.match(new RegExp(`<${tag}[\\s>]`, "g")) ?? [];
      const closed = email.html.match(new RegExp(`</${tag}>`, "g")) ?? [];
      expect(closed.length, `<${tag}>`).toBe(opened.length);
    }
  });

  it("supports dark mode", () => {
    expect(email.html).toContain('<meta name="color-scheme" content="light dark">');
    expect(email.html).toContain('<meta name="supported-color-schemes" content="light dark">');
    expect(email.html).toContain("@media (prefers-color-scheme:dark)");
  });

  it("opens with the wordmark as live text, followed by a single heading", () => {
    const visible = unescapeHtml(email.html.replace(/<[^>]+>/g, ""));
    expect(visible).toContain(`[${site.shortName}]`);
    expect(email.html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(email.text.startsWith(`[${site.shortName}]\n\n`)).toBe(true);
  });

  it("carries a hidden preheader line", () => {
    const preheader = email.html.match(/<div style="display:none;[^"]*">([^<]+)<\/div>/);
    expect(preheader?.[1].trim()).toBeTruthy();
  });

  it("has at most one button, with its URL repeated as visible text", () => {
    const buttons = [...email.html.matchAll(/<a href="([^"]*)" class="button"/g)];
    expect(buttons.length).toBeLessThanOrEqual(1);
    for (const [, href] of buttons) {
      expect(email.html).toContain(`>${href}</p>`);
    }
  });

  it("ends with who sent it, the Privacy Policy and why it was sent", () => {
    expect(email.html).toContain(`>${operator.brandName}<br>`);
    expect(email.html).toContain(`<a href="${privacyUrl}" class="muted"`);
    expect(email.html).toContain(">Privacy Policy</a>");
    expect(email.html).toContain(">You received this email because ");

    const footer = email.text.slice(email.text.indexOf("\n--\n"));
    expect(footer.startsWith(`\n--\n${operator.brandName}\n`)).toBe(true);
    expect(footer).toContain(`\n\nPrivacy Policy:\n${privacyUrl}\n\nYou received this email because `);
  });

  it("keeps the footer text at 12px or larger", () => {
    const footerStart = email.html.indexOf('class="rule"');
    expect(footerStart).toBeGreaterThan(0);
    const fontSizes = [...email.html.slice(footerStart).matchAll(/font-size:(\d+)px/g)].map(
      (match) => Number(match[1]),
    );
    expect(fontSizes.length).toBeGreaterThan(0);
    for (const size of fontSizes) expect(size).toBeGreaterThanOrEqual(12);
  });

  it("carries the same wording in the HTML and text parts", () => {
    const visible = unwrap(
      unescapeHtml(
        email.html
          .replace(/<head>[\s\S]*<\/head>/, "")
          .replace(/<!--[\s\S]*?-->/g, "")
          // Inline elements sit inside words (the wordmark's brackets); the rest separate blocks.
          .replace(/<\/?(span|a|i)\b[^>]*>/g, "")
          .replace(/<[^>]+>/g, " "),
      ),
    );
    const paragraphs = email.text
      .split("\n\n")
      .map((paragraph) => unwrap(paragraph).trim())
      // Laid out differently in text: the sender block ("--") and the "Label:\nURL" pairs.
      .filter((paragraph) => !paragraph.startsWith("--") && !paragraph.includes("https://"));
    expect(paragraphs.length).toBeGreaterThan(3);
    for (const paragraph of paragraphs) expect(visible).toContain(paragraph);
  });

  it("keeps the text part free of markup, with short lines", () => {
    expect(email.text).not.toMatch(/<\/?[a-z][^>]*>/i);
    expect(email.text).not.toMatch(/&(amp|lt|gt|quot|nbsp|middot|#\d+);/);
    expect(email.text.endsWith("\n")).toBe(true);
    expect(email.text).not.toMatch(/\n{3,}/);
    for (const line of email.text.split("\n")) {
      expect(line).toBe(line.trimEnd());
      if (urlsIn(line).length === 0) expect(line.length).toBeLessThanOrEqual(72);
    }
  });

  it("uses plain copy: no exclamation marks, no emojis", () => {
    const copy = `${email.subject}\n${email.text}`;
    expect(copy).not.toContain("!");
    expect(copy).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("mentions the newsletter only when it is switched on", () => {
    if (newsletter === true || statesNewsletterChoice) {
      expect(email.html).toMatch(/newsletter/i);
      expect(email.text).toMatch(/newsletter/i);
    } else {
      expect(`${email.subject}\n${email.html}\n${email.text}`).not.toMatch(/newsletter/i);
    }
  });
});

describe("confirmation email", () => {
  const signup = confirmationEmail(signupInput(false));
  const update = confirmationEmail(updateInput(true));

  it.each(signupCases)(
    "$name: links to the confirm button, the removal page and the Privacy Policy, nothing else",
    ({ email }) => {
      expect(hrefs(email.html)).toEqual([confirmUrl, unsubscribeUrl, privacyUrl]);
      expect(email.html).toContain(`<a href="${escapeHtml(confirmUrl)}" class="button"`);
      expect(urlsIn(email.text)).toEqual([confirmUrl, unsubscribeUrl, privacyUrl]);
    },
  );

  it.each(signupCases)("$name: has no subscriber links in the footer", ({ email }) => {
    // Nobody is subscribed yet: the way out is the removal link in the body.
    expect(email.html).not.toContain(">Unsubscribe</a>");
    expect(email.html).not.toContain(">Email preferences</a>");
    expect(email.text).not.toContain("\nUnsubscribe:\n");
    expect(email.text).not.toContain("\nEmail preferences:\n");
  });

  it.each(confirmationCases)("$name: carries nothing promotional", ({ email }) => {
    for (const part of [email.subject, email.html, email.text]) {
      expect(part).not.toContain(site.tagline);
      expect(part).not.toMatch(/follow|find us|join us|share|tell a friend/i);
      for (const channel of socials) {
        if (channel.url) expect(part).not.toContain(channel.url);
        if (channel.handle) expect(part).not.toContain(channel.handle);
        // A one-letter label such as "X" would match ordinary words.
        if (channel.label.length > 2) expect(part).not.toContain(channel.label);
      }
    }
  });

  it("says where and when the address was entered, in UTC", () => {
    expect(signup.subject).toBe(`Confirm your email for ${site.name}`);
    const text = unwrap(signup.text);
    expect(text).toContain(
      `This email address was entered at coah.example on ${requestedAtText} to join the ${site.name} waitlist. If that was you, please confirm:`,
    );
    expect(signup.html).toContain(`at coah.example on ${requestedAtText} to join`);
    expect(signup.html).toContain(">Confirm my email<");
    expect(signup.text).toContain(`\nConfirm my email:\n${confirmUrl}\n`);
  });

  it("prints the time of the request, not of the server's time zone or locale", () => {
    const email = confirmationEmail({
      ...signupInput(false),
      requestedAt: new Date("2027-01-01T03:30:00+05:30"),
    });
    expect(unwrap(email.text)).toContain("on 31 December 2026, 22:00 UTC to join");
  });

  it("lists exactly what confirming agrees to, in the order the form asked", () => {
    const text = unwrap(signup.text);
    expect(text).toContain(
      `By confirming, you agree that we may email you: - about the waitlist: your place, and your invitation when ${site.name} opens You can unsubscribe or have your data deleted at any time; every email we send has a link for that.`,
    );
    // The button comes before the list, which comes before the way out.
    const order = ["Confirm my email:", "By confirming, you agree", "If this wasn't you"].map(
      (phrase) => signup.text.indexOf(phrase),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
  });

  it("adds the newsletter to the request and to the list when it was asked for", () => {
    const text = unwrap(confirmationEmail(signupInput(true)).text);
    expect(text).toContain(
      `to join the ${site.name} waitlist and to receive the ${site.name} newsletter.`,
    );
    expect(text).toContain(
      `when ${site.name} opens - the ${site.name} newsletter, once it starts You can unsubscribe`,
    );
  });

  it("tells someone who did not sign up what happens, and how to remove the address now", () => {
    const text = unwrap(signup.text);
    expect(text).toContain(
      "If this wasn't you, you don't need to do anything. The link expires in 7 days, and an address that is never confirmed is deleted after 14 days. To remove it right now:",
    );
    expect(signup.text).toContain(`\nRemove this address:\n${unsubscribeUrl}\n`);
    expect(signup.html).toContain(">Remove this address</a>");
    expect(text).toContain("You are not subscribed to anything unless you confirm.");
  });

  it("says how long the link works and when the address is deleted, in the singular for one day", () => {
    const oneDay = confirmationEmail(signupInput(false, { expiresInDays: 1, deletedAfterDays: 1 }));
    for (const part of [oneDay.html, unwrap(oneDay.text)]) {
      expect(part).toContain(
        "The link expires in 1 day, and an address that is never confirmed is deleted after 1 day.",
      );
    }
  });

  it("does not promise to delete an address we already hold a record for", () => {
    const email = confirmationEmail(signupInput(false, { deletedAfterDays: null }));
    const text = unwrap(email.text);
    expect(text).toContain(
      "If this wasn't you, you don't need to do anything. The link expires in 7 days and nothing will change. To stop emails to this address or have its data deleted:",
    );
    expect(text).not.toMatch(/is deleted after/);
    expect(email.text).toContain(`\nRemove this address:\n${unsubscribeUrl}\n`);
  });

  it("words an update as a change to confirm, not as a new sign-up", () => {
    expect(update.subject).not.toBe(signup.subject);
    expect(update.subject).toMatch(/change/i);
    expect(update.html).toContain(">Confirm the change<");

    const text = unwrap(update.text);
    expect(text).toContain(
      `This email address already receives emails from ${site.name}. It was entered at coah.example on ${requestedAtText} to change what it receives.`,
    );
    expect(text).toContain(
      "If this wasn't you, you don't need to do anything. The link expires in 7 days and nothing will change.",
    );
    // Nothing is deleted or removed when a subscriber ignores a change request.
    expect(text).not.toMatch(/deleted after|Remove this address|to join the/);
  });

  it.each(updateCases)("$name: goes to a subscriber, so the footer has the way out", ({ email }) => {
    expect(hrefs(email.html)).toEqual([confirmUrl, privacyUrl, unsubscribeUrl, manageUrl]);
    expect(email.text).toContain(`\nUnsubscribe:\n${unsubscribeUrl}\n`);
    expect(email.text).toContain(`\nEmail preferences:\n${manageUrl}\n`);
  });
});

describe("emails to subscribers", () => {
  it.each(subscriberCases)(
    "$name: footer links to the Privacy Policy, unsubscribe and preferences",
    ({ email }) => {
      const footerLink = /<a href="([^"]*)" class="muted"[^>]*>([^<]*)<\/a>/g;
      const footerLinks = [...email.html.matchAll(footerLink)];
      expect(footerLinks.map(([, href, label]) => [unescapeHtml(href), label])).toEqual([
        [privacyUrl, "Privacy Policy"],
        [unsubscribeUrl, "Unsubscribe"],
        [manageUrl, "Email preferences"],
      ]);
      expect(email.text.endsWith(
        `\n\nUnsubscribe:\n${unsubscribeUrl}\n\nEmail preferences:\n${manageUrl}\n`,
      )).toBe(true);
    },
  );

  it("welcome: is a receipt of what was signed up for, with the way to change it", () => {
    const email = welcomeEmail({ ...subscriber, newsletter: false });
    const text = unwrap(email.text);
    expect(email.subject).toBe(`You're on the ${site.name} waitlist`);
    expect(text).toContain(
      `Thanks, your email is confirmed. What you signed up for: - Waitlist: yes. We'll email your invitation when ${site.name} opens. - Newsletter: no. Change your choices or delete your data any time:`,
    );
    expect(email.text).toContain(`\nOpen email preferences:\n${manageUrl}\n`);
    expect(email.html).toContain(">Open email preferences</a>");
    // A receipt asks for nothing, so it has no button.
    expect(email.html).not.toContain('class="button"');
  });

  it("welcome: records the newsletter when it was opted in to, and says it has not started", () => {
    const text = unwrap(welcomeEmail({ ...subscriber, newsletter: true }).text);
    expect(text).toContain("- Newsletter: yes. The first issue arrives when it starts.");
    expect(text).not.toContain("Newsletter: no");
  });

  it("welcome: points to the channels that are live, and only those", () => {
    const email = welcomeEmail({ ...subscriber, newsletter: false });
    for (const url of liveChannelUrls) {
      expect(hrefs(email.html)).toContain(url);
      expect(email.text.split("\n")).toContain(url);
    }
    for (const channel of upcomingChannels) {
      expect(email.html).not.toContain(channel.label);
      expect(email.text).not.toContain(channel.label);
    }
  });

  it("already subscribed: reassures, offers the preferences link and asks for nothing", () => {
    const email = alreadySubscribedEmail({ ...subscriber, newsletter: false });
    const text = unwrap(email.text);
    expect(text).toContain(
      `This address is already on the ${site.name} waitlist. Nothing has changed.`,
    );
    expect(text).toContain("If that wasn't you, you don't need to do anything.");
    expect(email.html).toContain(`<a href="${escapeHtml(manageUrl)}" class="button"`);
    expect(email.text).toContain(`\nOpen email preferences:\n${manageUrl}\n`);
  });

  it("already subscribed: states the newsletter status when it is on", () => {
    const text = unwrap(alreadySubscribedEmail({ ...subscriber, newsletter: true }).text);
    expect(text).toContain("Nothing has changed. You're still signed up for the newsletter too.");
  });

  it("manage link: carries the link and says to ignore the email if it was not asked for", () => {
    const email = manageLinkEmail(subscriber);
    expect(email.html).toContain(`<a href="${escapeHtml(manageUrl)}" class="button"`);
    expect(email.text).toContain(`\nOpen email preferences:\n${manageUrl}\n`);
    expect(unwrap(email.text)).toContain(
      "If you didn't ask for this link, you can ignore this email.",
    );
  });
});

/** The channel list comes from src/content/site.ts, so its edge cases are tested with a stand-in. */
describe("welcome: where to find us", () => {
  afterEach(() => {
    vi.doUnmock("@/content/site");
    vi.resetModules();
  });

  async function welcomeWithChannels(channels: SocialChannel[]): Promise<EmailContent> {
    vi.resetModules();
    vi.doMock("@/content/site", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@/content/site")>();
      return { ...actual, socials: channels };
    });
    const templates = await import("@/lib/email/templates");
    return templates.welcomeEmail({ ...subscriber, newsletter: false });
  }

  it("lists every live channel, each with its own link", async () => {
    const email = await welcomeWithChannels([
      { id: "x", label: "X", handle: "@example", url: "https://x.com/example" },
      { id: "youtube", label: "YouTube", handle: null, url: "https://youtube.com/@example" },
      { id: "tiktok", label: "TikTok", handle: null, url: null },
    ]);
    expect(hrefs(email.html)).toEqual([
      manageUrl,
      "https://x.com/example",
      "https://youtube.com/@example",
      privacyUrl,
      unsubscribeUrl,
      manageUrl,
    ]);
    expect(email.html).toContain(">X (@example)</a>");
    expect(email.html).toContain(">YouTube</a>");
    expect(email.text).toContain(
      "\n\nX (@example):\nhttps://x.com/example\n\nYouTube:\nhttps://youtube.com/@example\n\n",
    );
    expect(email.html).not.toContain("TikTok");
    expect(email.text).not.toContain("TikTok");
  });

  it("says nothing about channels while none is live", async () => {
    const email = await welcomeWithChannels([
      { id: "x", label: "X", handle: "@example", url: null },
    ]);
    expect(hrefs(email.html)).toEqual([manageUrl, privacyUrl, unsubscribeUrl, manageUrl]);
    expect(urlsIn(email.text)).toEqual([manageUrl, privacyUrl, unsubscribeUrl, manageUrl]);
    expect(email.text).not.toContain("find us");
    expect(email.text).not.toContain("@example");
  });
});

describe("escaping", () => {
  const hostile = `https://evil.example/?q="><script>alert(1)</script><a href='x' onclick="y">&amp;`;
  const hostileLinks = { manageUrl: hostile, unsubscribeUrl: hostile, privacyUrl: hostile };
  const hostileCases: { name: string; email: EmailContent }[] = [
    {
      name: "confirmation",
      email: confirmationEmail({
        ...signupInput(true),
        confirmUrl: hostile,
        removeUrl: hostile,
        privacyUrl: hostile,
      }),
    },
    {
      name: "confirmation of a change",
      email: confirmationEmail({
        ...updateInput(true),
        confirmUrl: hostile,
        removeUrl: hostile,
        privacyUrl: hostile,
        manageUrl: hostile,
      }),
    },
    { name: "welcome", email: welcomeEmail({ ...hostileLinks, newsletter: true }) },
    {
      name: "already subscribed",
      email: alreadySubscribedEmail({ ...hostileLinks, newsletter: true }),
    },
    { name: "manage link", email: manageLinkEmail(hostileLinks) },
  ];
  // Every element the template writes itself. A hostile value must not add to this list.
  const ownElements = "html head meta title style body div table tr td h1 p a span i br".split(" ");

  it.each(hostileCases)("$name: a hostile URL cannot add markup or attributes", ({ email }) => {
    expect(email.html).not.toContain(hostile);
    expect(email.html).not.toMatch(/<script/i);
    expect(email.html).not.toContain(`onclick="y"`);
    expect(email.html).not.toContain("href='x'");
    expect(email.html).toContain(`href="${escapeHtml(hostile)}"`);

    // The whole URL stays inside the attribute: decoding each href gives it back unchanged.
    const links = hrefs(email.html);
    expect(links).toContain(hostile);
    for (const href of links) expect([hostile, ...liveChannelUrls]).toContain(href);

    const elements = [...email.html.matchAll(/<([a-z][a-z0-9]*)/gi)].map((match) => match[1]);
    for (const element of new Set(elements)) expect(ownElements).toContain(element);
  });

  it.each(hostileCases)("$name: the text part prints the URL exactly as given", ({ email }) => {
    expect(email.text.split("\n")).toContain(hostile);
  });

  it("escapes the site's host name, which comes from configuration", () => {
    const email = confirmationEmail({ ...signupInput(false), siteHost: `<b>"evil"</b>.example` });
    expect(email.html).not.toContain("<b>");
    expect(email.html).toContain("at &lt;b&gt;&quot;evil&quot;&lt;/b&gt;.example on ");
    expect(unwrap(email.text)).toContain(`at <b>"evil"</b>.example on `);
  });

  it("does not let a URL close one of the conditional comments", () => {
    const email = confirmationEmail({
      ...signupInput(false),
      confirmUrl: "https://coah.example/confirm?token=--><![endif]-->x",
    });
    // Each "-->" in the document closes a comment the template opened itself.
    expect(email.html.match(/-->/g)).toHaveLength(email.html.match(/<!--/g)?.length ?? 0);
    expect(email.html).toContain("token=--&gt;&lt;![endif]--&gt;x");
  });
});

describe("purity", () => {
  it("returns the same output for the same input", () => {
    expect(confirmationEmail(signupInput(true))).toEqual(confirmationEmail(signupInput(true)));
    expect(confirmationEmail(updateInput(true))).toEqual(confirmationEmail(updateInput(true)));
    expect(welcomeEmail({ ...subscriber, newsletter: true })).toEqual(
      welcomeEmail({ ...subscriber, newsletter: true }),
    );
  });

  it("does not modify its input", () => {
    const input = Object.freeze({ ...subscriber, newsletter: true });
    expect(() => welcomeEmail(input)).not.toThrow();
    expect(() => alreadySubscribedEmail(input)).not.toThrow();
    expect(() => manageLinkEmail(input)).not.toThrow();
    expect(() => confirmationEmail(Object.freeze(signupInput(true)))).not.toThrow();
  });
});

/**
 * The footer depends on what the owner has filled in in src/content/legal.ts.
 * Every state is tested against a stand-in, so these tests do not change
 * meaning on the day the real details are filled in.
 */
describe("footer: who is sending", () => {
  type OperatorDetails = { legalName: string; postalAddress: string; contactEmail: string };

  const placeholders: OperatorDetails = {
    legalName: "[[TODO: legal name]]",
    postalAddress: "[[TODO: postal address]]",
    contactEmail: "[[TODO: contact email address]]",
  };
  const privacyLinkHtml = `<a href="${privacyUrl}" class="muted"`;

  afterEach(() => {
    vi.doUnmock("@/content/legal");
    vi.resetModules();
  });

  /** One of each email, rendered by a fresh copy of the templates that sees `details`. */
  async function emailsWithOperator(details: OperatorDetails): Promise<EmailContent[]> {
    vi.resetModules();
    vi.doMock("@/content/legal", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@/content/legal")>();
      return { ...actual, operator: { ...actual.operator, ...details } };
    });
    const templates = await import("@/lib/email/templates");
    return [
      templates.confirmationEmail(signupInput(true)),
      templates.confirmationEmail(updateInput(true)),
      templates.welcomeEmail({ ...subscriber, newsletter: true }),
      templates.alreadySubscribedEmail({ ...subscriber, newsletter: true }),
      templates.manageLinkEmail(subscriber),
    ];
  }

  it("prints only the brand while the details are placeholders", async () => {
    const emails = await emailsWithOperator(placeholders);
    expect(emails).toHaveLength(5);
    for (const email of emails) {
      expect(email.html).toContain(`>${operator.brandName}<br>${privacyLinkHtml}`);
      expect(email.text).toContain(`\n--\n${operator.brandName}\n\nPrivacy Policy:\n`);
      expect(email.html).not.toContain("TODO");
      expect(email.text).not.toContain("TODO");
    }
  });

  it("treats blank details like placeholders", async () => {
    const blank = { legalName: "  ", postalAddress: "", contactEmail: " " };
    for (const email of await emailsWithOperator(blank)) {
      expect(email.html).toContain(`>${operator.brandName}<br>${privacyLinkHtml}`);
      expect(email.text).toContain(`\n--\n${operator.brandName}\n\nPrivacy Policy:\n`);
    }
  });

  it("adds the legal name, the postal address and the contact email once they are filled in", async () => {
    const emails = await emailsWithOperator({
      legalName: "Example & Daughters Ltd",
      postalAddress: "1 Example Street, Exampleton EX1 2MP, Exampleland",
      contactEmail: "hello@coah.example",
    });
    for (const email of emails) {
      expect(email.html).toContain(
        `>${operator.brandName}<br>Example &amp; Daughters Ltd<br>` +
          `1 Example Street, Exampleton EX1 2MP, Exampleland<br>hello@coah.example<br>${privacyLinkHtml}`,
      );
      expect(email.text).toContain(
        `\n--\n${operator.brandName}\nExample & Daughters Ltd\n` +
          "1 Example Street, Exampleton EX1 2MP, Exampleland\nhello@coah.example\n\nPrivacy Policy:\n",
      );
    }
  });

  it("keeps the lines of a multi-line postal address", async () => {
    const emails = await emailsWithOperator({
      ...placeholders,
      legalName: "Example Person",
      postalAddress: "PO Box 1\nExampleton EX1 2MP\nExampleland",
    });
    for (const email of emails) {
      expect(email.html).toContain(
        `>${operator.brandName}<br>Example Person<br>PO Box 1<br>Exampleton EX1 2MP<br>Exampleland<br>${privacyLinkHtml}`,
      );
      expect(email.text).toContain(
        `\n--\n${operator.brandName}\nExample Person\nPO Box 1\nExampleton EX1 2MP\nExampleland\n\n`,
      );
    }
  });

  it("prints the contact email on its own when it is the only detail filled in", async () => {
    const emails = await emailsWithOperator({ ...placeholders, contactEmail: "hello@coah.example" });
    for (const email of emails) {
      expect(email.html).toContain(`>${operator.brandName}<br>hello@coah.example<br>${privacyLinkHtml}`);
      expect(email.text).toContain(`\n--\n${operator.brandName}\nhello@coah.example\n\n`);
    }
  });

  it("does not print the brand twice when it is also the legal name", async () => {
    const emails = await emailsWithOperator({ ...placeholders, legalName: operator.brandName });
    for (const email of emails) {
      expect(email.html).toContain(`>${operator.brandName}<br>${privacyLinkHtml}`);
      expect(email.text).toContain(`\n--\n${operator.brandName}\n\nPrivacy Policy:\n`);
    }
  });
});
