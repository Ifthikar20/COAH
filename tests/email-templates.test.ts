import { afterEach, describe, expect, it, vi } from "vitest";
import { operator } from "@/content/legal";
import { site, socials, type SocialChannel } from "@/content/site";
import {
  alreadySubscribedEmail,
  confirmationEmail,
  manageLinkEmail,
  welcomeEmail,
} from "@/lib/email/templates";
import type { EmailContent } from "@/lib/email/types";

// Each URL carries an "&", so the tests see it escaped in HTML and left alone in plain text.
const confirmUrl = "https://coah.example/confirm?token=c0nf1rm-t0ken&v=1";
const manageUrl = "https://coah.example/preferences?token=m4nage-t0ken&v=1";
const unsubscribeUrl = "https://coah.example/unsubscribe?token=uns0b-t0ken&v=1";
const subscriber = { manageUrl, unsubscribeUrl };

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const unescapeHtml = (value: string): string =>
  value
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
};

const confirmationCases: Case[] = [false, true].flatMap((newsletter) =>
  (["signup", "update"] as const).map((reason) => ({
    name: `confirmation (${reason}${newsletter ? ", newsletter" : ""})`,
    email: confirmationEmail({ confirmUrl, newsletter, expiresInDays: 7, reason }),
    urls: [confirmUrl],
    newsletter,
  })),
);

const subscriberCases: Case[] = [
  ...[false, true].flatMap((newsletter) => [
    {
      name: `welcome${newsletter ? " (newsletter)" : ""}`,
      email: welcomeEmail({ ...subscriber, newsletter }),
      urls: [manageUrl, unsubscribeUrl],
      newsletter,
    },
    {
      name: `already subscribed${newsletter ? " (newsletter)" : ""}`,
      email: alreadySubscribedEmail({ ...subscriber, newsletter }),
      urls: [manageUrl, unsubscribeUrl],
      newsletter,
    },
  ]),
  { name: "manage link", email: manageLinkEmail(subscriber), urls: [manageUrl, unsubscribeUrl] },
];

const allCases = [...confirmationCases, ...subscriberCases];

describe.each(allCases)("$name", ({ email, urls, newsletter }) => {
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

  it("says who sent it and why", () => {
    expect(email.html).toContain(">Sent by ");
    expect(email.html).toContain(">You received this email because ");
    expect(email.text).toContain("\n--\nSent by ");
    expect(email.text).toContain("\n\nYou received this email because ");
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
    if (newsletter === true) {
      expect(email.html).toMatch(/newsletter/i);
      expect(email.text).toMatch(/newsletter/i);
    } else {
      expect(`${email.subject}\n${email.html}\n${email.text}`).not.toMatch(/newsletter/i);
    }
  });
});

describe("confirmation email", () => {
  const signup = confirmationEmail({
    confirmUrl,
    newsletter: false,
    expiresInDays: 7,
    reason: "signup",
  });
  const update = confirmationEmail({
    confirmUrl,
    newsletter: true,
    expiresInDays: 7,
    reason: "update",
  });

  it.each(confirmationCases)("$name: the confirm button is its only link", ({ email }) => {
    expect(hrefs(email.html)).toEqual([confirmUrl]);
    expect(email.html).toContain(`<a href="${escapeHtml(confirmUrl)}" class="button"`);
    expect(urlsIn(email.text)).toEqual([confirmUrl]);
  });

  it.each(confirmationCases)("$name: has no unsubscribe or preferences link", ({ email }) => {
    for (const part of [email.html, email.text]) {
      expect(part).not.toMatch(/unsubscribe/i);
      expect(part).not.toMatch(/preferences/i);
    }
  });

  it.each(confirmationCases)("$name: carries nothing promotional", ({ email }) => {
    for (const part of [email.subject, email.html, email.text]) {
      expect(part).not.toContain(site.tagline);
      expect(part).not.toMatch(/follow|find us|join us|share|invite|tell a friend/i);
      for (const channel of socials) {
        if (channel.url) expect(part).not.toContain(channel.url);
        if (channel.handle) expect(part).not.toContain(channel.handle);
        // A one-letter label such as "X" would match ordinary words.
        if (channel.label.length > 2) expect(part).not.toContain(channel.label);
      }
    }
  });

  it("says why it was sent, what confirming means and what to do otherwise", () => {
    expect(signup.subject).toBe(`Confirm your email for ${site.name}`);
    expect(signup.html).toContain(">Confirm my email<");
    expect(signup.text).toContain(`\nConfirm my email:\n${confirmUrl}\n`);

    const text = unwrap(signup.text);
    expect(text).toContain(`asked to join the ${site.name} waitlist with this email address`);
    expect(text).toContain(
      "Confirming means we'll email you about your place on the waitlist and when the community opens.",
    );
    expect(text).toContain(
      "If you didn't ask for this, you can ignore this email. Nothing will be sent to you.",
    );
  });

  it("adds the newsletter to what confirming means when it was asked for", () => {
    const withNewsletter = confirmationEmail({
      confirmUrl,
      newsletter: true,
      expiresInDays: 7,
      reason: "signup",
    });
    expect(unwrap(withNewsletter.text)).toContain(
      `when the community opens, and send you the ${site.name} newsletter.`,
    );
  });

  it("says how long the link works, in the singular for one day", () => {
    expect(signup.html).toContain("The link works for 7 days.");
    expect(signup.text).toContain("The link works for 7 days.");

    const oneDay = confirmationEmail({
      confirmUrl,
      newsletter: false,
      expiresInDays: 1,
      reason: "signup",
    });
    expect(oneDay.html).toContain("The link works for 1 day.");
    expect(oneDay.text).toContain("The link works for 1 day.");
  });

  it("words an update as a change to confirm, not as a new sign-up", () => {
    expect(update.subject).not.toBe(signup.subject);
    expect(update.subject).toMatch(/change/i);
    expect(update.html).toContain(">Confirm the change<");

    const text = unwrap(update.text);
    expect(text).toContain(`already on the ${site.name} waitlist`);
    expect(text).toContain(
      "If you didn't ask for this, you can ignore this email. Nothing will change.",
    );
    // An existing subscriber keeps getting email, so the sign-up promise would be untrue here.
    expect(text).not.toContain("Nothing will be sent to you");
    expect(text).not.toContain("asked to join");
  });
});

describe("emails to subscribers", () => {
  it.each(subscriberCases)("$name: footer links to preferences and unsubscribe", ({ email }) => {
    const footerLink = /<a href="([^"]*)" class="muted"[^>]*>([^<]*)<\/a>/g;
    const footerLinks = [...email.html.matchAll(footerLink)];
    expect(footerLinks.map(([, href, label]) => [unescapeHtml(href), label])).toEqual([
      [manageUrl, "Email preferences"],
      [unsubscribeUrl, "Unsubscribe"],
    ]);
    expect(email.text).toContain(`\nEmail preferences:\n${manageUrl}\n`);
    expect(email.text).toContain(`\nUnsubscribe:\n${unsubscribeUrl}\n`);
  });

  it("welcome: confirms the place, says what happens next and how to leave", () => {
    const email = welcomeEmail({ ...subscriber, newsletter: false });
    const text = unwrap(email.text);
    expect(email.subject).toBe(`You're on the ${site.name} waitlist`);
    expect(text).toContain("You're on the list.");
    expect(text).toContain("We'll email you when the community opens.");
    expect(text).toContain("You can change what you receive or unsubscribe at any time");
    // A welcome is a letter: it asks for nothing, so it has no button.
    expect(email.html).not.toContain('class="button"');
  });

  it("welcome: says the newsletter starts later when it was opted in to", () => {
    const text = unwrap(welcomeEmail({ ...subscriber, newsletter: true }).text);
    expect(text).toContain("You're also signed up for the newsletter. It hasn't started yet");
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
      "https://x.com/example",
      "https://youtube.com/@example",
      manageUrl,
      unsubscribeUrl,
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
    expect(hrefs(email.html)).toEqual([manageUrl, unsubscribeUrl]);
    expect(urlsIn(email.text)).toEqual([manageUrl, unsubscribeUrl]);
    expect(email.text).not.toContain("find us");
    expect(email.text).not.toContain("@example");
  });
});

describe("escaping", () => {
  const hostile = `https://evil.example/?q="><script>alert(1)</script><a href='x' onclick="y">&amp;`;
  const hostileCases: { name: string; email: EmailContent }[] = [
    {
      name: "confirmation",
      email: confirmationEmail({
        confirmUrl: hostile,
        newsletter: true,
        expiresInDays: 7,
        reason: "signup",
      }),
    },
    {
      name: "welcome",
      email: welcomeEmail({ manageUrl: hostile, unsubscribeUrl: hostile, newsletter: true }),
    },
    {
      name: "already subscribed",
      email: alreadySubscribedEmail({
        manageUrl: hostile,
        unsubscribeUrl: hostile,
        newsletter: true,
      }),
    },
    {
      name: "manage link",
      email: manageLinkEmail({ manageUrl: hostile, unsubscribeUrl: hostile }),
    },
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

  it("does not let a URL close one of the conditional comments", () => {
    const email = confirmationEmail({
      confirmUrl: "https://coah.example/confirm?token=--><![endif]-->x",
      newsletter: false,
      expiresInDays: 7,
      reason: "signup",
    });
    // Each "-->" in the document closes a comment the template opened itself.
    expect(email.html.match(/-->/g)).toHaveLength(email.html.match(/<!--/g)?.length ?? 0);
    expect(email.html).toContain("token=--&gt;&lt;![endif]--&gt;x");
  });
});

describe("purity", () => {
  it("returns the same output for the same input", () => {
    const input = { confirmUrl, newsletter: true, expiresInDays: 7, reason: "signup" } as const;
    expect(confirmationEmail(input)).toEqual(confirmationEmail(input));
    expect(welcomeEmail({ ...subscriber, newsletter: true })).toEqual(
      welcomeEmail({ ...subscriber, newsletter: true }),
    );
  });

  it("does not modify its input", () => {
    const input = Object.freeze({ ...subscriber, newsletter: true });
    expect(() => alreadySubscribedEmail(input)).not.toThrow();
    expect(() => manageLinkEmail(input)).not.toThrow();
  });
});

/**
 * The footer depends on what the owner has filled in in src/content/legal.ts.
 * Both states are tested against a stand-in, so these tests do not change
 * meaning on the day the real details are filled in.
 */
describe("footer: who is sending", () => {
  type OperatorDetails = { legalName: string; postalAddress: string };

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
      templates.confirmationEmail({
        confirmUrl,
        newsletter: true,
        expiresInDays: 7,
        reason: "signup",
      }),
      templates.welcomeEmail({ ...subscriber, newsletter: true }),
      templates.alreadySubscribedEmail({ ...subscriber, newsletter: true }),
      templates.manageLinkEmail(subscriber),
    ];
  }

  it("uses the brand name and prints no address while the details are placeholders", async () => {
    const emails = await emailsWithOperator({
      legalName: "[[TODO: legal name]]",
      postalAddress: "[[TODO: postal address]]",
    });
    expect(emails).toHaveLength(4);
    for (const email of emails) {
      expect(email.html).toContain(`>Sent by ${operator.brandName}</p>`);
      expect(email.text).toContain(`\n--\nSent by ${operator.brandName}\n\nYou received`);
      expect(email.html).not.toContain("TODO");
      expect(email.text).not.toContain("TODO");
    }
  });

  it("treats blank details like placeholders", async () => {
    for (const email of await emailsWithOperator({ legalName: "  ", postalAddress: "" })) {
      expect(email.html).toContain(`>Sent by ${operator.brandName}</p>`);
      expect(email.text).toContain(`\n--\nSent by ${operator.brandName}\n\nYou received`);
    }
  });

  it("uses the legal name and the postal address once they are filled in", async () => {
    const emails = await emailsWithOperator({
      legalName: "Example & Daughters Ltd",
      postalAddress: "1 Example Street, Exampleton EX1 2MP, Exampleland",
    });
    for (const email of emails) {
      expect(email.html).toContain(
        ">Sent by Example &amp; Daughters Ltd<br>1 Example Street, Exampleton EX1 2MP, Exampleland</p>",
      );
      expect(email.text).toContain(
        "\n--\nSent by Example & Daughters Ltd\n1 Example Street, Exampleton EX1 2MP, Exampleland\n\n",
      );
      expect(email.html).not.toContain(`Sent by ${operator.brandName}`);
      expect(email.text).not.toContain(`Sent by ${operator.brandName}`);
    }
  });

  it("keeps the lines of a multi-line postal address", async () => {
    const emails = await emailsWithOperator({
      legalName: "Example Person",
      postalAddress: "PO Box 1\nExampleton EX1 2MP\nExampleland",
    });
    for (const email of emails) {
      expect(email.html).toContain(
        ">Sent by Example Person<br>PO Box 1<br>Exampleton EX1 2MP<br>Exampleland</p>",
      );
      expect(email.text).toContain(
        "\n--\nSent by Example Person\nPO Box 1\nExampleton EX1 2MP\nExampleland\n\n",
      );
    }
  });
});
