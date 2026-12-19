import { site } from "@/content/site";
import { escapeHtml } from "@/lib/html";
import type { SignupMode, WaitlistOverview } from "@/lib/waitlist/service";

/** Where the two CSV downloads live. Must match src/app/api/admin/export/route.ts. */
const EXPORT_PATH = "/api/admin/export";

export type OverviewPageInput = {
  counts: WaitlistOverview;
  /** When the counts were read. */
  asOf: Date;
  mode: SignupMode;
  /** True when a real email provider is configured, as opposed to the development outbox. */
  emailProviderConfigured: boolean;
  /** True when DATABASE_URL points at a Postgres server, as opposed to the embedded development database. */
  databaseConfigured: boolean;
};

type Setting = { label: string; status: string; detail: string };

function settings(input: OverviewPageInput): Setting[] {
  const emails: Setting = input.emailProviderConfigured
    ? {
        label: "Confirmation emails",
        status: "On",
        detail: "Every new address gets a confirmation link and only joins once it is used.",
      }
    : input.mode === "double_opt_in"
      ? {
          label: "Confirmation emails",
          status: "Test mode",
          detail:
            "Emails are written to the server log instead of being sent. Set RESEND_API_KEY and EMAIL_FROM to send them.",
        }
      : {
          label: "Confirmation emails",
          status: "Off",
          detail:
            "Addresses are added without being confirmed. Set RESEND_API_KEY and EMAIL_FROM to send confirmation links.",
        };

  const database: Setting = input.databaseConfigured
    ? {
        label: "Database",
        status: "Connected",
        detail: "Sign-ups are stored in the Postgres database set in DATABASE_URL.",
      }
    : {
        label: "Database",
        status: "Test mode",
        detail: "Sign-ups are stored in a test database on this machine. Set DATABASE_URL before launch.",
      };

  return [emails, database];
}

/** "2026-12-19 12:05 UTC". */
const timestamp = (date: Date): string => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;

const number = (value: number): string => value.toLocaleString("en-GB");

const STYLES = `
:root{color-scheme:light dark}
body{margin:0;padding:2.5rem 1.25rem 4rem;background:#fff;color:#0a0a0a;font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:40rem;margin:0 auto}
h1{margin:0;font-size:1.75rem;line-height:1.2;letter-spacing:-0.02em}
h2{margin:2.5rem 0 0.5rem;font-size:1rem}
p{margin:0.5rem 0 0}
a{color:inherit}
.muted{color:#6b6b6b}
table{width:100%;border-collapse:collapse}
th,td{padding:0.6rem 0;border-bottom:1px solid #e0e0e0;text-align:left;vertical-align:top;font-weight:400}
td.count{width:6rem;text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
td.status{width:6rem;text-align:right;font-weight:600;white-space:nowrap}
th small{display:block;line-height:1.4}
ul{margin:0.5rem 0 0;padding-left:1.25rem}
li{margin-top:0.5rem}
@media (prefers-color-scheme:dark){
body{background:#0a0a0a;color:#f5f5f5}
.muted{color:#a3a3a3}
th,td{border-color:#2e2e2e}
}
`;

/**
 * Nothing on the page comes from another origin and it runs no scripts, so its
 * policy forbids everything except its own inline stylesheet. It is declared in
 * the document because the site-wide header (next.config.ts), written for
 * pages that do run scripts, replaces any policy header a route sets itself.
 * A document's own policy can only tighten the header's, never loosen it.
 */
const CONTENT_SECURITY_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/**
 * The owner's overview as one self-contained HTML document: numbers only,
 * never an address, with no scripts and nothing loaded from anywhere.
 * Every value is escaped on its way in.
 */
export function renderOverviewPage(input: OverviewPageInput): string {
  const { counts } = input;

  const countRow = (label: string, note: string, value: number): string =>
    `<tr><th scope="row">${escapeHtml(label)}<small class="muted">${escapeHtml(note)}</small></th>` +
    `<td class="count">${escapeHtml(number(value))}</td></tr>`;

  const settingRow = ({ label, status, detail }: Setting): string =>
    `<tr><th scope="row">${escapeHtml(label)}<small class="muted">${escapeHtml(detail)}</small></th>` +
    `<td class="status">${escapeHtml(status)}</td></tr>`;

  const title = `Waitlist overview: ${site.name}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(CONTENT_SECURITY_POLICY)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<p class="muted">${escapeHtml(site.name)}</p>
<h1>Waitlist overview</h1>
<p class="muted">As of ${escapeHtml(timestamp(input.asOf))}. Reload the page for current numbers.</p>

<h2>People</h2>
<table>
${countRow("On the list", "People who have joined and have not unsubscribed.", counts.active)}
${countRow("Newsletter", "People on the list who opted in to the newsletter.", counts.newsletter)}
${countRow("Waiting to confirm", "Signed up, but have not used their confirmation link yet.", counts.pending)}
${countRow("Unsubscribed", "Kept only so that they are not emailed again.", counts.unsubscribed)}
</table>

<h2>New confirmations</h2>
<table>
${countRow("Last 7 days", "Addresses confirmed for the first time.", counts.confirmedLast7Days)}
${countRow("Last 30 days", "Addresses confirmed for the first time.", counts.confirmedLast30Days)}
</table>

<h2>Setup</h2>
<table>
${settings(input).map(settingRow).join("\n")}
</table>

<h2>Download</h2>
<ul>
<li><a href="${escapeHtml(EXPORT_PATH)}">People on the list (CSV)</a><br><span class="muted">Everyone you may email, with their unsubscribe links.</span></li>
<li><a href="${escapeHtml(`${EXPORT_PATH}?include=all`)}">All records (CSV)</a><br><span class="muted">Also includes people waiting to confirm and people who unsubscribed. Never email those.</span></li>
</ul>
<p class="muted">The files contain email addresses. Keep them private.</p>
</main>
</body>
</html>
`;
}
