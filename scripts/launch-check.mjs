#!/usr/bin/env node
/**
 * Pre-launch checklist: `npm run check:launch`.
 *
 * Tells the site owner, in plain words, what still has to be filled in or set
 * before the waitlist goes live, and exits with code 1 while a blocking item is
 * open, so it can also guard a deployment.
 *
 * Plain JavaScript without dependencies on purpose: it has to run on a fresh
 * checkout, before anything is installed or built. For the same reason it reads
 * the content files as text instead of importing TypeScript.
 *
 * Secrets are checked for presence and length only. Their values are never printed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LEGAL_FILE = "src/content/legal.ts";
const SITE_FILE = "src/content/site.ts";
const CONFIG_FILE = "src/lib/config.ts";

/** Used when src/lib/config.ts cannot be read; the same number it ships with. */
const DEFAULT_MIN_SECRET_LENGTH = 32;
/** Guesses are rate-limited by the site, but a short password is still a weak lock on the whole list. */
const MIN_ADMIN_PASSWORD_LENGTH = 12;
const LINE_WIDTH = 88;
/** The same pattern src/lib/config.ts checks BEEHIIV_PUBLICATION_ID against. */
const BEEHIIV_PUBLICATION_ID_PATTERN = /^pub_[0-9a-fA-F-]+$/;

/* ------------------------------------------------------------------ output */

// https://no-color.org: any non-empty NO_COLOR switches colour off. Colour is
// also skipped when the output is piped, so logs and files stay clean.
const useColor = !process.env.NO_COLOR && process.stdout.isTTY === true && process.env.TERM !== "dumb";
const paint = (code, text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);

// Every marker reads the same without colour: the character carries the meaning.
const MARKERS = {
  ok: paint("32", "\u2713"),
  blocker: paint("31", "x"),
  warning: paint("33", "!"),
  note: paint("2", "-"),
};

const totals = { blocker: 0, warning: 0 };

function wrap(text, indent) {
  const width = LINE_WIDTH - indent.length;
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.map((wrapped) => indent + wrapped).join("\n");
}

function heading(title) {
  console.log(`\n${paint("1", title)}`);
}

/** One checklist line, with an optional explanation underneath. */
function report(level, title, detail) {
  if (level === "blocker" || level === "warning") totals[level] += 1;
  console.log(`  ${MARKERS[level]} ${wrap(title, "    ").trimStart()}`);
  // A line break in the detail is kept, so a command gets a line of its own.
  for (const paragraph of detail ? detail.split("\n") : []) console.log(paint("2", wrap(paragraph, "    ")));
}

/** A dimmed explanation that belongs to a whole section. */
function explain(text) {
  console.log(paint("2", wrap(text, "  ")));
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/* ------------------------------------------------------- reading the files */

function readText(relativePath) {
  try {
    return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
  } catch {
    return null;
  }
}

/** Every .ts and .tsx file under `relativeDir`, as paths relative to the repository. */
function sourceFiles(relativeDir) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(ROOT, relativeDir), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const relativePath = `${relativeDir}/${entry.name}`;
      if (entry.isDirectory()) return sourceFiles(relativePath);
      return /\.tsx?$/.test(entry.name) ? [relativePath] : [];
    });
}

/**
 * Whether the text at `index` sits in a comment. A line-based guess, which is
 * enough for content files: the line starts like a comment, or a `//` appears
 * earlier on it that is not the `//` of a URL.
 */
function isInComment(source, index) {
  const lineStart = source.lastIndexOf("\n", index - 1) + 1;
  const before = source.slice(lineStart, index);
  return /^\s*(\/\/|\/\*|\*)/.test(before) || /(^|[^:])\/\//.test(before);
}

/**
 * Values the owner still has to fill in: `todo("what")` calls and literal
 * `[[TODO: what]]` markers. Returns `{ what, line }` in file order.
 */
function findUnfilled(source) {
  const found = [];
  const add = (index, what) => {
    if (isInComment(source, index)) return;
    const line = source.slice(0, index).split("\n").length;
    found.push({ line, what: what.replace(/\s+/g, " ").trim() });
  };

  const call = /todo\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*,?\s*\)/g;
  for (const match of source.matchAll(call)) add(match.index, match[2].replace(/\\(.)/g, "$1"));

  // Written out by hand instead of through todo(). The `$` exclusion skips the
  // template inside the todo() helper itself.
  const literal = /\[\[TODO:\s*([^\]$]+)\]\]/g;
  for (const match of source.matchAll(literal)) add(match.index, match[1]);

  return found.sort((a, b) => a.line - b.line);
}

/** A number written as `name: 18,` at the start of a line (so not one quoted in a comment). */
function numberSetting(source, name) {
  const match = new RegExp(`^\\s*${name}\\s*:\\s*(\\d+)`, "m").exec(source);
  return match ? Number(match[1]) : null;
}

/** A string written as `name: "value"` or `const NAME = "value"` at the start of a line. */
function stringSetting(source, name) {
  const match = new RegExp(`^\\s*(?:export\\s+const\\s+)?${name}\\s*[:=]\\s*"([^"]*)"`, "m").exec(source);
  return match ? match[1] : null;
}

/** The channels in src/content/site.ts as `{ label, url }`; `url` is null while a channel is not live. */
function readChannels(source) {
  const list = /\bsocials\b[^=]*=\s*\[([\s\S]*?)\]\s*;/.exec(source);
  if (!list) return null;
  const channels = [];
  for (const [entry] of list[1].matchAll(/\{[^{}]*\}/g)) {
    const label = /\blabel\s*:\s*"([^"]+)"/.exec(entry);
    const url = /\burl\s*:\s*(null|"([^"]*)")/.exec(entry);
    if (label && url) channels.push({ label: label[1], url: url[2] || null });
  }
  return channels.length > 0 ? channels : null;
}

/* ------------------------------------------------- environment variables */

/**
 * A small .env reader: `KEY=VALUE` lines, optional `export`, optional quotes,
 * `#` comments. Multi-line values are not supported; nothing here needs them.
 */
function parseEnvFile(text) {
  const values = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^export\s+/, "");
    if (!line || line.startsWith("#")) continue;
    const equals = line.indexOf("=");
    if (equals <= 0) continue;
    const key = line.slice(0, equals).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(equals + 1).trim();
    const quote = value[0];
    const closing = quote === '"' || quote === "'" || quote === "`" ? value.lastIndexOf(quote) : -1;
    if (closing > 0) {
      value = value.slice(1, closing);
    } else {
      // Unquoted: a " #" starts a comment.
      value = value.replace(/\s+#.*$/, "");
    }
    values.set(key, value);
  }
  return values;
}

/**
 * The places Next.js reads variables from for a production build, in its
 * order: the first place that defines a name wins.
 */
function loadEnvironment() {
  const sources = [{ label: "this terminal", values: new Map(Object.entries(process.env)) }];
  for (const file of [".env.production.local", ".env.local", ".env.production", ".env"]) {
    const text = readText(file);
    if (text !== null) sources.push({ label: file, values: parseEnvFile(text), isFile: true });
  }
  return sources;
}

function createLookup(sources) {
  /** The trimmed value and where it came from, or null when unset or empty (which is how the app reads it). */
  return (name) => {
    const source = sources.find(({ values }) => values.has(name));
    if (!source) return null;
    const raw = source.values.get(name) ?? "";
    // Next.js expands "$NAME" inside .env files; "\$" is how a real dollar sign is written.
    const unescapedDollar = source.isFile === true && /(^|[^\\])\$/.test(raw);
    const value = raw.replace(/\\\$/g, "$").trim();
    return value ? { value, from: source.label, unescapedDollar } : null;
  };
}

/** Example values from .env.example and the README that were never replaced. */
const looksLikePlaceholder = (value) =>
  /your-domain\.com|example\.(com|org|net)|USER:PASSWORD@|re_x{4,}|replace[-_ ]?(me|this|with)|change[-_ ]?me/i.test(
    value,
  );

/** The address inside `Name <address>` or a bare address; null when there is none. */
function emailAddress(value) {
  const match = /<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(value) ?? /^([^<>\s]+@[^<>\s]+)$/.exec(value);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Whether two host names belong to the same site, e.g. coreofahuman.com and
 * send.coreofahuman.com. Compares the last two labels, or three under a
 * country-code suffix such as .co.uk. A guess, used only to print a note.
 */
function sameSite(hostA, hostB) {
  const siteOf = (host) => {
    const labels = host.toLowerCase().split(".");
    const [second, top] = labels.slice(-2);
    const countrySuffix = labels.length >= 3 && top.length === 2 && second.length <= 3;
    return labels.slice(countrySuffix ? -3 : -2).join(".");
  };
  return siteOf(hostA) === siteOf(hostB);
}

/* ------------------------------------------------------------- the checks */

function checkOperatorDetails() {
  heading("1. Your details and the legal pages");

  const legal = readText(LEGAL_FILE);
  if (legal === null) {
    report("blocker", `Could not read ${LEGAL_FILE}`, "This file holds your legal name, address and the consent wording.");
    return;
  }

  // The legal pages and the email templates are searched too, in case a value
  // to fill in was written there instead of in src/content.
  const files = [...sourceFiles("src/content"), ...sourceFiles("src/app"), ...sourceFiles("src/lib/email")];
  const unfilled = files.flatMap((file) => {
    const source = file === LEGAL_FILE ? legal : readText(file);
    return source === null ? [] : findUnfilled(source).map((entry) => ({ ...entry, file }));
  });
  if (unfilled.length === 0) {
    report("ok", "Every detail is filled in");
  } else {
    explain(
      'Each line below is a todo("...") placeholder. Replace the whole todo("...") with the real ' +
        'value in quotes, for example  legalName: "Jane Doe",  and save the file. These values appear ' +
        "in the Privacy Policy, the Terms and at the foot of every email.",
    );
    for (const { what, file, line } of unfilled) report("blocker", `To fill in: ${what}`, `${file}, line ${line}`);
  }

  for (const name of ["contactEmail", "privacyEmail"]) {
    const value = stringSetting(legal, name);
    if (value !== null && !emailAddress(value)) {
      report("warning", `${name} does not look like an email address`, `${LEGAL_FILE}: write it as "name@your-domain.com".`);
    }
  }

  const minimumAge = numberSetting(legal, "minimumAge");
  if (minimumAge === null) {
    report("warning", `Could not read the minimum age from ${LEGAL_FILE}`);
  } else if (minimumAge < 16) {
    report("blocker", `Minimum age to join is ${minimumAge}`, "Below 16 brings children's-data rules into play. Use 18 (recommended) or 16.");
  } else {
    report("ok", `Minimum age to join: ${minimumAge}`);
  }

  const unconfirmedDays = numberSetting(legal, "unconfirmedDays");
  const linkDays = numberSetting(legal, "confirmationLinkDays");
  if (unconfirmedDays === null || linkDays === null) {
    report("warning", `Could not read the retention periods from ${LEGAL_FILE}`);
  } else {
    report("ok", `Sign-ups that never confirm are deleted after ${plural(unconfirmedDays, "day", "days")}`);
    report("ok", `A confirmation link works for ${plural(linkDays, "day", "days")}`);
    if (linkDays > unconfirmedDays) {
      report(
        "warning",
        "The confirmation link outlives the sign-up it confirms",
        "confirmationLinkDays should not be larger than unconfirmedDays: the address is deleted first.",
      );
    }
  }

  const consentVersion = stringSetting(legal, "CONSENT_VERSION");
  if (consentVersion) {
    report("note", `Consent wording version: ${consentVersion}`, "Change this version whenever you change the consent wording.");
  }
}

function checkChannels() {
  heading("2. Channels");

  const site = readText(SITE_FILE);
  const channels = site === null ? null : readChannels(site);
  if (!channels) {
    report("warning", `Could not read the channel list from ${SITE_FILE}`);
    return;
  }
  for (const { label, url } of channels) {
    if (url) report("ok", `${label}: ${url}`);
    else report("note", `${label}: no link yet, shown as coming soon`, `Add its address as "url" in ${SITE_FILE} when the channel exists.`);
  }
}

function checkEnvironment() {
  heading("3. Settings (environment variables)");

  const sources = loadEnvironment();
  const lookup = createLookup(sources);
  const files = sources.filter((source) => source.isFile).map((source) => source.label);
  explain(
    `Read from this terminal${files.length > 0 ? ` and from ${files.join(", ")}` : ""}. ` +
      "Settings you entered only at your host (for example in the Vercel dashboard) cannot be " +
      "seen from here: put the same values in a file named .env.local to have them checked.",
  );

  const dollarWarning = (name, entry) => {
    if (!entry.unescapedDollar) return;
    report("warning", `${name} contains a $ sign`, `In ${entry.from}, write \\$ instead of $, or the value will be read wrongly.`);
  };

  // Database. The app reads DATABASE_URL first and POSTGRES_URL second.
  const databaseName = lookup("DATABASE_URL") ? "DATABASE_URL" : "POSTGRES_URL";
  const database = lookup(databaseName);
  if (!database) {
    report("blocker", "DATABASE_URL is not set", 'Without a database every sign-up is answered with "Sign-ups are paused on this site right now."');
  } else if (looksLikePlaceholder(database.value)) {
    report("blocker", `${databaseName} is still the example value`, "Paste the connection string from your database provider.");
  } else if (!/^postgres(ql)?:\/\//i.test(database.value)) {
    report("blocker", `${databaseName} does not look like a Postgres connection string`, "It should start with postgres:// or postgresql://");
  } else {
    report("ok", `Database: ${databaseName} is set (from ${database.from})`);
    dollarWarning(databaseName, database);
  }

  // Secret for signing links.
  const configSource = readText(CONFIG_FILE);
  const minSecretLength =
    (configSource && Number(/MIN_SECRET_LENGTH\s*=\s*(\d+)/.exec(configSource)?.[1])) || DEFAULT_MIN_SECRET_LENGTH;
  const secret = lookup("APP_SECRET");
  // Node is already needed to run this script, so this works on every computer.
  const howToGenerate =
    "Generate one with:\n" + `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`;
  if (!secret) {
    report("blocker", "APP_SECRET is not set", `It signs every emailed link; without it sign-ups stay closed. ${howToGenerate}`);
  } else if (looksLikePlaceholder(secret.value)) {
    report("blocker", "APP_SECRET is still an example value", howToGenerate);
  } else if (secret.value.length < minSecretLength) {
    report(
      "blocker",
      `APP_SECRET is too short (${secret.value.length} characters, needs at least ${minSecretLength})`,
      `The site ignores a secret this short and keeps sign-ups closed. ${howToGenerate}`,
    );
  } else {
    report("ok", `APP_SECRET is set (${secret.value.length} characters, from ${secret.from})`);
    dollarWarning("APP_SECRET", secret);
  }

  // Email. Both values or neither: one without the other switches email off.
  const apiKey = lookup("RESEND_API_KEY");
  const from = lookup("EMAIL_FROM");
  const fromAddress = from ? emailAddress(from.value) : null;
  if (!apiKey && !from) {
    report(
      "blocker",
      "RESEND_API_KEY and EMAIL_FROM are not set: no confirmation emails",
      'Without them the live site answers every sign-up with "Sign-ups are paused on this site right now." ' +
        "Set both before you launch.",
    );
  } else if (!apiKey || !from) {
    report(
      "blocker",
      `${apiKey ? "EMAIL_FROM" : "RESEND_API_KEY"} is missing (${apiKey ? "RESEND_API_KEY" : "EMAIL_FROM"} is set)`,
      "The site needs both to send email. With only one, it sends nothing and adds addresses without confirmation.",
    );
  } else {
    if (looksLikePlaceholder(apiKey.value)) {
      report("blocker", "RESEND_API_KEY is still the example value", "Create an API key in your Resend account and paste it.");
    } else {
      report("ok", `RESEND_API_KEY is set (from ${apiKey.from})`);
      dollarWarning("RESEND_API_KEY", apiKey);
    }

    if (!fromAddress) {
      report("blocker", "EMAIL_FROM does not contain an email address", "Write it as:\n  Core of a Human <hello@your-domain.com>");
    } else if (looksLikePlaceholder(from.value)) {
      report("blocker", "EMAIL_FROM is still the example value", "Use an address on the domain you verified with Resend.");
    } else if (fromAddress.endsWith("@resend.dev")) {
      report(
        "blocker",
        "EMAIL_FROM uses Resend's test sender",
        "Mail from @resend.dev only reaches your own Resend account address. Verify your own domain and send from it.",
      );
    } else {
      report("ok", `EMAIL_FROM: ${from.value}`);
      if (/^(no-?reply|do-?not-?reply)@/.test(fromAddress)) {
        report("warning", "EMAIL_FROM is a no-reply address", "People answer emails to unsubscribe. Use an address that receives mail, or set EMAIL_REPLY_TO.");
      }
    }
  }

  const replyTo = lookup("EMAIL_REPLY_TO");
  if (replyTo && !emailAddress(replyTo.value)) {
    report("warning", "EMAIL_REPLY_TO does not look like an email address");
  } else if (replyTo) {
    report("ok", `EMAIL_REPLY_TO: ${replyTo.value}`);
  } else if (apiKey && from) {
    report("note", "EMAIL_REPLY_TO is not set: replies go to the EMAIL_FROM address", "Make sure that mailbox exists and somebody reads it.");
  }

  // Public address of the site: every emailed link starts with it.
  const siteUrl = lookup("NEXT_PUBLIC_SITE_URL");
  let siteHost = null;
  if (!siteUrl) {
    report(
      "blocker",
      "NEXT_PUBLIC_SITE_URL is not set",
      "Every link in an email starts with this address. Set it to your site's public address, for example https://your-domain.com",
    );
  } else if (!URL.canParse(siteUrl.value) || !/^https?:$/.test(new URL(siteUrl.value).protocol)) {
    report("blocker", "NEXT_PUBLIC_SITE_URL is not a web address", "Write it in full, for example https://your-domain.com");
  } else if (looksLikePlaceholder(siteUrl.value)) {
    report("blocker", "NEXT_PUBLIC_SITE_URL is still the example value", "Set it to your site's public address.");
  } else {
    const url = new URL(siteUrl.value);
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
    if (isLocal) {
      report("warning", `NEXT_PUBLIC_SITE_URL points to this computer (${siteUrl.value})`, "Fine for development. For the live site use its public https address.");
    } else if (url.protocol !== "https:") {
      report("warning", `NEXT_PUBLIC_SITE_URL is not https (${siteUrl.value})`, "Mail providers only accept one-click unsubscribe links that start with https://");
    } else {
      report("ok", `NEXT_PUBLIC_SITE_URL: ${siteUrl.value}`);
      siteHost = url.hostname;
    }
    if (url.pathname !== "/" || url.search || url.hash) {
      report("warning", "NEXT_PUBLIC_SITE_URL has something after the domain", "Use only the address of the home page, without a path.");
    }
  }

  if (siteHost && fromAddress && !looksLikePlaceholder(fromAddress)) {
    const fromHost = fromAddress.slice(fromAddress.indexOf("@") + 1);
    if (!fromHost.endsWith("resend.dev") && !sameSite(siteHost, fromHost)) {
      report(
        "warning",
        `Emails come from ${fromHost} but their links point to ${siteHost}`,
        "Mail providers trust email more when its links are on the sender's own domain.",
      );
    }
  }

  // Owner's password for the overview and the export.
  const adminPassword = lookup("ADMIN_PASSWORD");
  if (!adminPassword) {
    report("warning", "ADMIN_PASSWORD is not set", "Without it there is no way to see or download the list from the site.");
  } else if (looksLikePlaceholder(adminPassword.value)) {
    report("blocker", "ADMIN_PASSWORD is still an example value", "Anyone who has read the README could open your list. Choose your own.");
  } else if (adminPassword.value.length < MIN_ADMIN_PASSWORD_LENGTH) {
    report(
      "warning",
      `ADMIN_PASSWORD is short (${adminPassword.value.length} characters)`,
      `It protects every address on the list. Use at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`,
    );
  } else {
    report("ok", `ADMIN_PASSWORD is set (${adminPassword.value.length} characters, from ${adminPassword.from})`);
    dollarWarning("ADMIN_PASSWORD", adminPassword);
  }

  // Secret for the daily clean-up of unconfirmed sign-ups.
  const cronSecret = lookup("CRON_SECRET");
  if (!cronSecret) {
    report(
      "warning",
      "CRON_SECRET is not set: the daily clean-up is off",
      "Unconfirmed sign-ups are then only deleted when somebody signs up or you open /admin, so on a quiet " +
        "site one can stay longer than the 14 days the Privacy Policy promises. Set it (README, section 3).",
    );
  } else if (looksLikePlaceholder(cronSecret.value)) {
    report("blocker", "CRON_SECRET is still an example value", "Generate your own, the same way as APP_SECRET.");
  } else {
    report("ok", `CRON_SECRET is set (from ${cronSecret.from})`);
    dollarWarning("CRON_SECRET", cronSecret);
  }
}

/** Whether the Privacy Policy's provider list in src/content/legal.ts names beehiiv (the "newsletter" provider). */
function policyListsBeehiiv(legal) {
  const list = /\bserviceProviders\b[^=]*=\s*\[([\s\S]*?)\n\]\s*;/.exec(legal);
  if (!list) return null;
  // Comments are dropped first, so a commented-out entry does not count.
  const code = list[1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  return /\bid\s*:\s*"newsletter"/.test(code);
}

function checkBeehiiv() {
  heading("4. beehiiv (optional newsletter list)");

  const lookup = createLookup(loadEnvironment());
  const apiKey = lookup("BEEHIIV_API_KEY");
  const publicationId = lookup("BEEHIIV_PUBLICATION_ID");
  const audience = lookup("BEEHIIV_AUDIENCE");
  const webhookSecret = lookup("BEEHIIV_WEBHOOK_SECRET");
  const legal = readText(LEGAL_FILE);
  const listed = legal === null ? null : policyListsBeehiiv(legal);

  if (!apiKey && !publicationId) {
    if (listed) {
      report(
        "warning",
        "The Privacy Policy names beehiiv, but the beehiiv connection is not set up",
        `Either set BEEHIIV_API_KEY and BEEHIIV_PUBLICATION_ID, or remove the "newsletter" entry from serviceProviders in ${LEGAL_FILE}.`,
      );
    } else {
      report("note", "beehiiv is not connected", 'Optional. See "Saving subscribers to beehiiv" in the README.');
    }
    if (webhookSecret) {
      report("warning", "BEEHIIV_WEBHOOK_SECRET is set, but the connection is not", "The webhook only works with the connection on.");
    }
    return;
  }

  if (!apiKey || !publicationId) {
    report(
      "blocker",
      `${apiKey ? "BEEHIIV_PUBLICATION_ID" : "BEEHIIV_API_KEY"} is missing (${apiKey ? "BEEHIIV_API_KEY" : "BEEHIIV_PUBLICATION_ID"} is set)`,
      "The site needs both to connect to beehiiv. With only one, the connection stays off.",
    );
    return;
  }

  let ready = true;
  if (looksLikePlaceholder(apiKey.value)) {
    report("blocker", "BEEHIIV_API_KEY is still an example value", "Create an API key in beehiiv: Settings > Workspace Settings > API.");
    ready = false;
  } else {
    report("ok", `BEEHIIV_API_KEY is set (from ${apiKey.from})`);
  }
  if (!BEEHIIV_PUBLICATION_ID_PATTERN.test(publicationId.value)) {
    report(
      "blocker",
      "BEEHIIV_PUBLICATION_ID does not look like a beehiiv publication id",
      'It starts with "pub_", for example pub_00000000-0000-0000-0000-000000000000. Copy it from Settings > Workspace Settings > API in beehiiv. The site ignores the connection until it is fixed.',
    );
    ready = false;
  } else {
    report("ok", `BEEHIIV_PUBLICATION_ID: ${publicationId.value}`);
  }

  const audienceValue = (audience?.value ?? "newsletter").toLowerCase();
  if (audienceValue !== "newsletter" && audienceValue !== "all") {
    report("blocker", 'BEEHIIV_AUDIENCE must be "newsletter" or "all"', "The site ignores the connection until it is fixed.");
    ready = false;
  } else if (audienceValue === "all") {
    report(
      "warning",
      "BEEHIIV_AUDIENCE is \"all\": waitlist-only people are copied to beehiiv too",
      "beehiiv sends every post you publish to all subscribers, and it cannot keep someone off those posts. " +
        "People who only joined the waitlist would receive your newsletter, which they never asked for. " +
        `Use "newsletter" unless you only ever send to a segment, and change the beehiiv entry in ${LEGAL_FILE} to say who is sent.`,
    );
  } else {
    report("ok", "Only newsletter subscribers are copied to beehiiv (BEEHIIV_AUDIENCE: newsletter)");
  }

  if (!webhookSecret) {
    report(
      "note",
      "No beehiiv webhook: unsubscribes made in beehiiv reach the site when the sync runs",
      'On a paid beehiiv plan, add the webhook (README). Otherwise run the sync on a schedule, for example daily, and press "Sync now" on /admin before every send.',
    );
    if (!lookup("ADMIN_PASSWORD")) {
      report("warning", "ADMIN_PASSWORD is not set, so the beehiiv sync cannot be run", "The sync is behind the same password as the overview.");
    }
  } else if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(webhookSecret.value)) {
    report("warning", "BEEHIIV_WEBHOOK_SECRET does not look like a signing secret", 'It starts with "whsec_". The site ignores the webhook until it is fixed.');
  } else {
    report("ok", `BEEHIIV_WEBHOOK_SECRET is set (from ${webhookSecret.from})`);
  }

  if (ready && listed === false) {
    report(
      "warning",
      "beehiiv is connected, but the Privacy Policy does not name it",
      `beehiiv receives subscribers' email addresses, so it must be listed. Add the "newsletter" entry back to serviceProviders in ${LEGAL_FILE}.`,
    );
  } else if (listed === null) {
    report("warning", `Could not read the provider list in ${LEGAL_FILE}`);
  }
}

function printReminders() {
  heading("5. Things only you can check");
  const reminders = [
    "A lawyer has reviewed the Privacy Policy and the Terms. They are drafts, not legal advice.",
    "Your sending domain is verified at Resend and has a DMARC record (README, \"Putting it online\").",
    "Open tracking and click tracking are switched off for that domain at Resend. The Privacy Policy promises there is none.",
    "After deploying: sign up with your own address, confirm, then unsubscribe, and run the one-click unsubscribe test from the README.",
    "Somebody reads the inbox that replies go to, and removes people who ask by email.",
  ];
  const lookup = createLookup(loadEnvironment());
  if (lookup("BEEHIIV_API_KEY")) {
    reminders.push(
      "In beehiiv: your postal address is set for the publication, no welcome automation is switched on for new subscribers, and open and click tracking match what the Privacy Policy says (it currently promises no tracking).",
      "In beehiiv: after deploying, confirm a test address on the site and check that it appears in beehiiv as Active without any email from beehiiv.",
    );
  }
  for (const reminder of reminders) report("note", reminder);
}

function printSummary() {
  console.log("");
  const legend = "x = fix before launch   ! = worth a look   - = for your information";
  if (totals.blocker > 0) {
    const also = totals.warning > 0 ? `, and ${plural(totals.warning, "warning", "warnings")}` : "";
    console.log(paint("31", `Not ready yet: ${plural(totals.blocker, "thing", "things")} to fix before launch${also}.`));
  } else if (totals.warning > 0) {
    console.log(paint("33", `Nothing blocks the launch, but ${plural(totals.warning, "warning deserves", "warnings deserve")} a look.`));
  } else {
    console.log(paint("32", "Everything this script can check is in place."));
  }
  console.log(paint("2", legend));
}

console.log(paint("1", "Core of a Human: launch check"));
checkOperatorDetails();
checkChannels();
checkEnvironment();
checkBeehiiv();
printReminders();
printSummary();

// Set instead of calling process.exit(), so everything printed above is
// flushed even when the output is piped.
process.exitCode = totals.blocker > 0 ? 1 : 0;
