"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { Button, Card, Notice } from "@/components/elements";
import { CONSENT_VERSION, consent, operator, retention } from "@/content/legal";
import {
  FIELD,
  LIMITS,
  ROUTES,
  WAITLIST_ENDPOINT,
  type WaitlistFailure,
  type WaitlistFieldError,
  type WaitlistRequest,
  type WaitlistResponse,
  type WaitlistSuccess,
} from "@/lib/waitlist/contract";

/** Recorded with the sign-up so the owner can tell which form it came from. */
const SOURCE = "home";

/** Long enough for a slow connection, short enough that "Joining…" never hangs forever. */
const REQUEST_TIMEOUT_MS = 20_000;

/** Deliberately loose: the server decides what a valid address is, this only catches obvious slips. */
const PLAUSIBLE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMAIL_MESSAGES: Record<WaitlistFieldError, string> = {
  required: "Enter your email address.",
  invalid: "Enter a valid email address, for example name@example.com.",
  too_long: `Email addresses can be at most ${LIMITS.emailMaxLength} characters long.`,
};
const TERMS_MESSAGE = `To join, confirm that you're ${operator.minimumAge} or older and that you agree to the Terms.`;
const OUTDATED_MESSAGE = "This page is out of date. Reload it and try again.";
const GENERIC_MESSAGE = "Something went wrong. Please try again.";

/** The documents named in the consent sentence. The sentence itself comes from src/content/legal.ts. */
const CONSENT_DOCUMENTS: Record<string, string> = {
  Terms: ROUTES.terms,
  "Privacy Policy": ROUTES.privacy,
};

type FieldErrors = { email?: string; terms?: string };
type FocusTarget = "email" | "terms" | "submit" | "heading";
type Joined = { status: WaitlistSuccess["status"]; email: string };

const GENERIC_FAILURE: WaitlistFailure = { ok: false, error: "server_error" };

function checkEmail(email: string): WaitlistFieldError | null {
  if (email === "") return "required";
  if (email.length > LIMITS.emailMaxLength) return "too_long";
  return PLAUSIBLE_EMAIL.test(email) ? null : "invalid";
}

/**
 * The response body crosses a trust boundary (a proxy can answer instead of the API),
 * so it is checked against the contract before anything is read from it.
 */
function parseResponse(body: unknown): WaitlistResponse {
  if (typeof body !== "object" || body === null) return GENERIC_FAILURE;
  const data = body as Record<string, unknown>;

  if (data.ok === true) {
    return data.status === "confirmation_sent" || data.status === "joined"
      ? { ok: true, status: data.status }
      : GENERIC_FAILURE;
  }

  switch (data.error) {
    case "invalid":
      return {
        ok: false,
        error: "invalid",
        fields: typeof data.fields === "object" && data.fields !== null ? data.fields : {},
      };
    case "rate_limited":
      return {
        ok: false,
        error: "rate_limited",
        retryAfterSeconds: typeof data.retryAfterSeconds === "number" ? data.retryAfterSeconds : 0,
      };
    case "email_failed":
    case "unavailable":
      return { ok: false, error: data.error };
    default:
      return GENERIC_FAILURE;
  }
}

/** Never rejects: a network failure, a timeout and an unreadable answer all become a generic failure. */
async function send(request: WaitlistRequest): Promise<WaitlistResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(WAITLIST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    return parseResponse(await response.json());
  } catch {
    return GENERIC_FAILURE;
  } finally {
    clearTimeout(timer);
  }
}

function waitText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes === 1) return "about a minute";
  if (minutes < 120) return `about ${minutes} minutes`;
  return `about ${Math.round(minutes / 60)} hours`;
}

function describeFailure(failure: WaitlistFailure): { fields: FieldErrors; message: string | null } {
  switch (failure.error) {
    case "invalid": {
      const { email, terms, consentVersion } = failure.fields;
      const fields: FieldErrors = {
        email: email ? (EMAIL_MESSAGES[email] ?? EMAIL_MESSAGES.invalid) : undefined,
        terms: terms ? TERMS_MESSAGE : undefined,
      };
      // A consent-version mismatch means this page was loaded before the wording changed.
      if (consentVersion) return { fields, message: OUTDATED_MESSAGE };
      return { fields, message: fields.email || fields.terms ? null : GENERIC_MESSAGE };
    }
    case "rate_limited":
      return {
        fields: {},
        message: `Too many attempts. Try again in ${waitText(failure.retryAfterSeconds)}.`,
      };
    case "email_failed":
      return {
        fields: {},
        message:
          "We saved your request but couldn't send the confirmation email. Try again in a minute.",
      };
    case "unavailable":
      return { fields: {}, message: "Sign-ups aren't open on this site yet." };
    case "server_error":
      return { fields: {}, message: GENERIC_MESSAGE };
  }
}

const subscribeToNothing = () => () => {};

/** False on the server and while hydrating, true once the page is interactive. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

/** consent.terms, word for word, with the names of the two documents turned into links. */
function TermsSentence({ hintId }: { hintId: string }) {
  const pattern = new RegExp(`(${Object.keys(CONSENT_DOCUMENTS).join("|")})`);
  return consent.terms.split(pattern).map((part, index) => {
    const href = CONSENT_DOCUMENTS[part];
    if (!href) return part;
    return (
      // A new tab, so reading a document does not throw away what is typed in the form.
      <a key={index} href={href} target="_blank" rel="noopener" aria-describedby={hintId}>
        {part}
      </a>
    );
  });
}

/**
 * The sign-up card. Without JavaScript it is a plain form that posts to the API,
 * which answers with a redirect. With JavaScript the same fields are sent as JSON
 * and the card shows the outcome in place.
 */
export function WaitlistCard() {
  const id = useId();
  const emailId = `${id}-email`;
  const emailErrorId = `${id}-email-error`;
  const newsletterId = `${id}-newsletter`;
  const termsId = `${id}-terms`;
  const termsErrorId = `${id}-terms-error`;
  const trapId = `${id}-trap`;
  const newTabHintId = `${id}-new-tab`;

  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // State alone could let a second submit through before the first re-render.
  const inFlight = useRef(false);

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget } | null>(null);

  // Focus moves after the render that shows the error or the result, so a screen
  // reader lands on an element that already carries its message.
  useEffect(() => {
    if (!focusRequest) return;
    const targets: Record<FocusTarget, HTMLElement | null | undefined> = {
      email: emailRef.current,
      terms: termsRef.current,
      submit: formRef.current?.querySelector<HTMLElement>("button[type='submit']"),
      heading: headingRef.current,
    };
    targets[focusRequest.target]?.focus();
  }, [focusRequest]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => {
      const value = data.get(name);
      return typeof value === "string" ? value : "";
    };
    const request: WaitlistRequest = {
      email: text(FIELD.email).trim(),
      newsletter: data.has(FIELD.newsletter),
      terms: data.has(FIELD.terms),
      consentVersion: CONSENT_VERSION,
      source: SOURCE,
      [FIELD.honeypot]: text(FIELD.honeypot),
    };

    const emailProblem = checkEmail(request.email);
    const problems: FieldErrors = {
      email: emailProblem ? EMAIL_MESSAGES[emailProblem] : undefined,
      terms: request.terms ? undefined : TERMS_MESSAGE,
    };
    if (problems.email || problems.terms) {
      setFieldErrors(problems);
      setFormMessage(null);
      setFocusRequest({ target: problems.email ? "email" : "terms" });
      return;
    }

    // A disabled button can drop keyboard focus; remember to hand it back if the attempt fails.
    const submitHadFocus =
      document.activeElement instanceof HTMLButtonElement && form.contains(document.activeElement);

    inFlight.current = true;
    setSubmitting(true);
    setFieldErrors({});
    setFormMessage(null);
    const response = await send(request);
    inFlight.current = false;
    setSubmitting(false);

    if (response.ok) {
      setJoined({ status: response.status, email: request.email });
      setFocusRequest({ target: "heading" });
      return;
    }

    const failure = describeFailure(response);
    setFieldErrors(failure.fields);
    setFormMessage(failure.message);
    if (failure.fields.email) setFocusRequest({ target: "email" });
    else if (failure.fields.terms) setFocusRequest({ target: "terms" });
    else if (submitHadFocus) setFocusRequest({ target: "submit" });
  }

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  // The form comes back empty and unticked: a different address is a new request with its own consent.
  function startOver() {
    setJoined(null);
    setFocusRequest({ target: "email" });
  }

  return (
    <Card className="signup" aria-label="Join the waitlist">
      {joined ? (
        <div className="signup-result">
          <p className="label">
            {joined.status === "confirmation_sent" ? "One more step" : "All set"}
          </p>
          <h2 ref={headingRef} tabIndex={-1}>
            {joined.status === "confirmation_sent" ? "Check your inbox" : "You're on the list."}
          </h2>
          <div className="signup-result-body" role="status">
            {joined.status === "confirmation_sent" ? (
              <>
                <p>
                  We sent a confirmation link to{" "}
                  <strong className="signup-address">{joined.email}</strong>. You&apos;re on the
                  list once you confirm.
                </p>
                <p className="hint">
                  The link works for {retention.confirmationLinkDays} days. If the email
                  doesn&apos;t arrive, check your spam folder.
                </p>
              </>
            ) : (
              <p>
                We&apos;ll email <strong className="signup-address">{joined.email}</strong> about
                your place and when the community opens.
              </p>
            )}
          </div>
          <Button type="button" variant="secondary" onClick={startOver}>
            Use a different address
          </Button>
        </div>
      ) : (
        <form
          ref={formRef}
          className="signup-form"
          method="post"
          action={WAITLIST_ENDPOINT}
          // The browser's own validation stays on until this component can show its inline messages.
          noValidate={hydrated}
          onSubmit={handleSubmit}
        >
          <div className="field">
            <label className="field-label" htmlFor={emailId}>
              Email address
            </label>
            <input
              ref={emailRef}
              className="input"
              id={emailId}
              type="email"
              name={FIELD.email}
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="you@example.com"
              required
              maxLength={LIMITS.emailMaxLength}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={fieldErrors.email ? emailErrorId : undefined}
              onChange={() => clearFieldError("email")}
            />
            {fieldErrors.email ? (
              <p className="field-error" id={emailErrorId}>
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <p className="signup-statement">{consent.waitlist}</p>

          <div className="signup-choices">
            <div className="check">
              <input type="checkbox" id={newsletterId} name={FIELD.newsletter} />
              <label htmlFor={newsletterId}>{consent.newsletter}</label>
            </div>

            <div className="check">
              <input
                ref={termsRef}
                type="checkbox"
                id={termsId}
                name={FIELD.terms}
                required
                aria-invalid={fieldErrors.terms ? true : undefined}
                aria-describedby={fieldErrors.terms ? termsErrorId : undefined}
                onChange={() => clearFieldError("terms")}
              />
              <label htmlFor={termsId}>
                <TermsSentence hintId={newTabHintId} />
              </label>
              {fieldErrors.terms ? (
                <p className="field-error" id={termsErrorId}>
                  {fieldErrors.terms}
                </p>
              ) : null}
            </div>
            <span id={newTabHintId} hidden>
              Opens in a new tab
            </span>
          </div>

          <input type="hidden" name={FIELD.consentVersion} value={CONSENT_VERSION} />
          <input type="hidden" name={FIELD.source} value={SOURCE} />

          {/* A trap for bots that fill in every field. People never see or reach it. */}
          <div className="trap" aria-hidden="true">
            <label htmlFor={trapId}>Leave this field empty</label>
            <input type="text" id={trapId} name={FIELD.honeypot} tabIndex={-1} autoComplete="off" />
          </div>

          {formMessage ? <Notice tone="error">{formMessage}</Notice> : null}

          <div className="signup-submit">
            <Button type="submit" className="button-block" disabled={submitting}>
              {submitting ? "Joining…" : "Join the waitlist"}
            </Button>
            <p className="hint">{consent.footnote}</p>
          </div>
        </form>
      )}

      {/* Always in the page, so the change of text is announced. */}
      <p className="visually-hidden" role="status">
        {submitting ? "Joining the waitlist…" : ""}
      </p>
    </Card>
  );
}
