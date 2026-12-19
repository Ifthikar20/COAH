import type { BeehiivState, SubscriberStatus } from "./store";

/** One line of the owner's export. Timestamps are ISO 8601 in UTC. */
export type SubscriberExportRow = {
  email: string;
  status: SubscriberStatus;
  verified: boolean;
  waitlist: boolean;
  newsletter: boolean;
  consent_version: string;
  source: string | null;
  created_at: string;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
  /** What we believe beehiiv holds for the address: none, subscribed or unsubscribed. */
  beehiiv_state: BeehiivState;
  /** Personal links, so every email sent from another tool can still carry a working opt-out. */
  manage_url: string;
  unsubscribe_url: string;
};

const COLUMNS = [
  "email",
  "status",
  "verified",
  "waitlist",
  "newsletter",
  "consent_version",
  "source",
  "created_at",
  "confirmed_at",
  "unsubscribed_at",
  "beehiiv_state",
  "manage_url",
  "unsubscribe_url",
] as const satisfies readonly (keyof SubscriberExportRow)[];

/** RFC 4180: a header line, CRLF line ends, quotes only where needed. */
export function toCsv(rows: readonly SubscriberExportRow[]): string {
  const lines = [COLUMNS.join(","), ...rows.map((row) => COLUMNS.map((column) => cell(row[column])).join(","))];
  return lines.map((line) => `${line}\r\n`).join("");
}

function cell(value: string | boolean | null): string {
  if (value === null) return "";
  let text = String(value);
  // Spreadsheets run a cell that starts with one of these as a formula. An
  // email address can legally start with "+", "-" or "=", and it is typed by a
  // stranger, so such a cell is made inert with a leading apostrophe.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
