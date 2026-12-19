/**
 * Thrown when this deployment is missing something sign-ups cannot work
 * without (a database, the app secret). The API answers "unavailable" for it
 * instead of treating it as a crash.
 */
export class NotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotConfiguredError";
  }
}

/**
 * Checks by name rather than with `instanceof`: the bundler can load this
 * module more than once (pages and route handlers are built separately), and
 * an error created by one copy is not an instance of the other copy's class.
 */
export function isNotConfiguredError(error: unknown): error is NotConfiguredError {
  return error instanceof Error && error.name === "NotConfiguredError";
}
