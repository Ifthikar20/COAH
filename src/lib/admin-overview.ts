import { site } from "@/content/site";
import { escapeHtml } from "@/lib/html";
import type { JobAction, SyncOverview, SyncSummary } from "@/lib/newsletter/sync";
import type { SignupMode, WaitlistOverview } from "@/lib/waitlist/service";

/** Where the two CSV downloads live. Must match src/app/api/admin/export/route.ts. */
const EXPORT_PATH = "/api/admin/export";
/** The "Sync now" button posts here. Must match src/app/api/admin/sync/route.ts. */
export const SYNC_PATH = "/api/admin/sync";
const OVERVIEW_PATH = "/admin";

export type OverviewPageInput = {
  counts: WaitlistOverview;
  /** When the counts were read. */
  asOf: Date;
  mode: SignupMode;
  /** Why sign-ups are refused on this deployment, or null when they are taken. */
  signupBlocker: string | null;
  /** True when a real email provider is configured, as opposed to the development outbox. */
  emailProviderConfigured: boolean;
  /** True when DATABASE_URL points at a Postgres server, as opposed to the embedded development database. */
  databaseConfigured: boolean;
  /** The beehiiv connection's state, or null when it is off. */
  beehiiv: SyncOverview | null;
};

type Setting = { label: string; status: string; detail: string };

function settings(input: OverviewPageInput): Setting[] {
  const signups: Setting = input.signupBlocker
    ? {
        label: "Sign-ups",
        status: "Closed",
        detail: `The form tells visitors that sign-ups are paused. ${input.signupBlocker}`,
      }
    : { label: "Sign-ups", status: "Open", detail: "The sign-up form is taking sign-ups." };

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
          detail: "No email can be sent. Set RESEND_API_KEY and EMAIL_FROM to send confirmation links.",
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

  const beehiiv: Setting = input.beehiiv
    ? {
        label: "beehiiv",
        status: "Connected",
        detail: "Newsletter subscribers are copied to your beehiiv publication. Details below.",
      }
    : {
        label: "beehiiv",
        status: "Off",
        detail:
          "Not connected. To keep your newsletter list in beehiiv, see \"Saving subscribers to beehiiv\" in the README.",
      };

  return [signups, emails, database, beehiiv];
}

/** "2026-12-19 12:05 UTC". */
const timestamp = (date: Date): string => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;

const number = (value: number): string => value.toLocaleString("en-GB");

const ACTION_LABEL: Record<JobAction, string> = {
  subscribe: "Add to beehiiv",
  unsubscribe: "Unsubscribe in beehiiv",
  delete: "Delete from beehiiv (erased person)",
};

const countRow = (label: string, note: string, value: number): string =>
  `<tr><th scope="row">${escapeHtml(label)}<small class="muted">${escapeHtml(note)}</small></th>` +
  `<td class="count">${escapeHtml(number(value))}</td></tr>`;

const statusRow = (label: string, detail: string, status: string): string =>
  `<tr><th scope="row">${escapeHtml(label)}<small class="muted">${escapeHtml(detail)}</small></th>` +
  `<td class="status">${escapeHtml(status)}</td></tr>`;

/** The beehiiv section: numbers and error texts only, never an address. */
function beehiivSection(sync: SyncOverview | null): string {
  if (!sync) return "";
  const audience =
    sync.audience === "all"
      ? "Everyone on the list is copied, casting-only people included. They receive every post you send to all subscribers."
      : "Only people on the list who opted in to the newsletter are copied.";
  const unsubscribes = sync.webhookEnabled
    ? "beehiiv tells the site straight away (webhook). Sync now also checks."
    : "No webhook: the site finds out when Sync now (or your scheduled sync) runs.";

  const rows = [
    statusRow("Who is copied", audience, sync.audience === "all" ? "Everyone" : "Newsletter"),
    statusRow(
      "In beehiiv",
      "People who should be in beehiiv, and how many of them beehiiv has accepted.",
      `${number(sync.inStep)} of ${number(sync.shouldBeThere)}`,
    ),
    countRow(
      "Left through beehiiv",
      "Unsubscribed with beehiiv's own link. Never added back unless they opt in again on this site.",
      sync.leftThroughBeehiiv,
    ),
    countRow("Waiting to be sent", "Changes queued for beehiiv, including ones being retried.", sync.queued),
    countRow("Failing", "Changes beehiiv has not accepted yet. They are retried automatically.", sync.failingCount),
    countRow(
      "Erased, not yet deleted in beehiiv",
      "People who deleted their data. Their address stays in this site's database only until beehiiv confirms the deletion.",
      sync.pendingDeletes,
    ),
    statusRow("Unsubscribes made in beehiiv", unsubscribes, sync.webhookEnabled ? "Webhook" : "Sync now"),
    statusRow(
      "Last check with beehiiv",
      "When the site last compared its list with beehiiv's.",
      sync.lastReconcileAt ? timestamp(sync.lastReconcileAt) : "Never",
    ),
  ];
  if (sync.pausedUntil) {
    rows.push(
      statusRow(
        "Paused",
        "beehiiv asked the site to slow down. Queued changes continue after this time.",
        timestamp(sync.pausedUntil),
      ),
    );
  }

  const failing =
    sync.failing.length === 0
      ? ""
      : `<h3>Failing changes</h3>
<ul>
${sync.failing
  .map(
    (job) =>
      `<li><strong>${escapeHtml(ACTION_LABEL[job.action])}</strong>: ${escapeHtml(
        `${job.attempts} ${job.attempts === 1 ? "attempt" : "attempts"}, next ${timestamp(job.nextAttemptAt)}`,
      )}<br><span class="muted">${escapeHtml(job.lastError ?? "No error recorded.")}</span></li>`,
  )
  .join("\n")}
</ul>`;
  const deletesWarning =
    sync.failingDeletes > 0
      ? `<p class="warning">${escapeHtml(
          `${number(sync.failingDeletes)} ${sync.failingDeletes === 1 ? "deletion has" : "deletions have"} failed so far. ` +
            "Until beehiiv accepts them, those erased addresses remain in this site's database. Check the errors below, " +
            "or delete the people by hand in beehiiv and press Sync now.",
        )}</p>`
      : "";

  return `
<h2>beehiiv</h2>
<table>
${rows.join("\n")}
</table>
${deletesWarning}
${failing}
<form method="post" action="${escapeHtml(SYNC_PATH)}">
<button type="submit">Sync now</button>
</form>
<p class="muted">Sends queued changes, adds people who are missing from beehiiv, and checks a batch of subscribers for unsubscribes made in beehiiv.</p>
`;
}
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
h3{margin:1.5rem 0 0.25rem;font-size:0.95rem}
form{margin:1.25rem 0 0}
button{font:inherit;font-weight:600;padding:0.5rem 1rem;border:1px solid currentColor;border-radius:0.375rem;background:transparent;color:inherit;cursor:pointer}
.warning{font-weight:600}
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
/** With the beehiiv connection on, the page has one form: "Sync now", posting to this site. */
const CONTENT_SECURITY_POLICY_WITH_FORM =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'";

function documentHead(title: string, policy: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(policy)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>`;
}

/**
 * The owner's overview as one self-contained HTML document: numbers only,
 * never an address, with no scripts and nothing loaded from anywhere.
 * Every value is escaped on its way in.
 */
export function renderOverviewPage(input: OverviewPageInput): string {
  const { counts } = input;

  const settingRow = ({ label, status, detail }: Setting): string => statusRow(label, detail, status);

  const title = `Casting list overview: ${site.name}`;
  const policy = input.beehiiv ? CONTENT_SECURITY_POLICY_WITH_FORM : CONTENT_SECURITY_POLICY;

  return `${documentHead(title, policy)}
<body>
<main>
<p class="muted">${escapeHtml(site.name)}</p>
<h1>Casting list overview</h1>
<p class="muted">As of ${escapeHtml(timestamp(input.asOf))}. Reload the page for current numbers.</p>

<h2>People</h2>
<table>
${countRow("On the list", "People who have signed up and have not unsubscribed.", counts.active)}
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

${beehiivSection(input.beehiiv)}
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

/** The answer to "Sync now" from the overview page: what happened, in numbers. */
export function renderSyncResultPage(result: SyncSummary | null, asOf: Date): string {
  const title = `beehiiv sync: ${site.name}`;
  const body = result
    ? `<table>
${countRow("Sent to beehiiv", "Queued changes beehiiv accepted.", result.jobs.succeeded)}
${countRow("Failed", "Will be tried again later.", result.jobs.failed)}
${countRow("Left for later", "beehiiv's limit of requests per minute was reached.", result.jobs.postponed)}
${countRow("Newly queued", "People missing from beehiiv, or still there although they should not be.", result.queuedByBackfill.subscribe + result.queuedByBackfill.unsubscribe)}
${countRow("Checked with beehiiv", "Subscribers whose status in beehiiv was looked up.", result.reconciliation.checked)}
${countRow("Unsubscribed in beehiiv", "Switched off on this site as well.", result.reconciliation.optedOut)}
${countRow("Still waiting", "Changes in the queue after this run.", result.queued)}
</table>`
    : `<p>The beehiiv connection is off, so there was nothing to sync.</p>`;

  return `${documentHead(title, CONTENT_SECURITY_POLICY)}
<body>
<main>
<p class="muted">${escapeHtml(site.name)}</p>
<h1>beehiiv sync</h1>
<p class="muted">Finished at ${escapeHtml(timestamp(asOf))}.</p>
${body}
<p><a href="${escapeHtml(OVERVIEW_PATH)}">Back to the overview</a></p>
</main>
</body>
</html>
`;
}
