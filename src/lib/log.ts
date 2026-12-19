/**
 * Helpers for writing logs that contain no personal data. Logs outlive the
 * database rows they talk about and are read by more people, so an email
 * address must never reach them.
 */

const EMAIL_LIKE = /[^\s"'<>(),;:@]+@[^\s"'<>(),;:@]+/g;

/** No log line needs more than this, and it bounds the work on text that somebody else controls. */
const MAX_LOGGED_LENGTH = 2000;

/**
 * Blanks out anything shaped like an email address in text we did not write
 * ourselves (error messages, a provider's response). Over-long text is cut.
 */
export function redactEmails(text: string): string {
  const bounded = text.length > MAX_LOGGED_LENGTH ? `${text.slice(0, MAX_LOGGED_LENGTH)}…` : text;
  return bounded.replace(EMAIL_LIKE, "[address]");
}

/**
 * A one-line description of an error that is safe to log: its name, its
 * message with addresses removed, and its code when it has one (a Postgres
 * SQLSTATE, a Node errno, an HTTP status). Deliberately not the whole object:
 * database errors carry the offending row in their `detail` property.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "a non-Error value was thrown";
  const { code, details } = error as {
    code?: unknown;
    details?: { status?: unknown; body?: unknown };
  };
  const parts = [`${error.name}: ${redactEmails(error.message)}`];
  if (typeof code === "string" || typeof code === "number") parts.push(`code ${code}`);
  if (typeof details?.status === "number") parts.push(`status ${details.status}`);
  if (typeof details?.body === "string" && details.body !== "") {
    parts.push(`response ${redactEmails(details.body)}`);
  }
  return parts.join(" | ");
}

/** Where the error came from: the "at …" lines only, because the first line repeats the message. */
function stackFrames(error: unknown, max = 6): string {
  if (!(error instanceof Error) || !error.stack) return "";
  const frames = error.stack.split("\n").filter((line) => line.trimStart().startsWith("at "));
  return frames.slice(0, max).join("\n");
}

/** Logs an error nobody expected, for the place (`scope`) that caught it. */
export function logUnexpected(scope: string, error: unknown): void {
  const frames = stackFrames(error);
  console.error(`[${scope}] ${describeError(error)}${frames ? `\n${frames}` : ""}`);
}
