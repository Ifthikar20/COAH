"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button, Notice } from "@/components/elements";
import { RollText } from "@/components/motion";
import { signupCard } from "@/content/home";
import { CONSENT_VERSION, consent, isTodo, operator } from "@/content/legal";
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

/** Long enough for a slow connection, short enough that "Joining…" never hangs forever. */
const REQUEST_TIMEOUT_MS = 20_000;

/** Deliberately loose: the server decides what a valid address is, this only catches obvious slips. */
const PLAUSIBLE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMAIL_MESSAGES: Record<WaitlistFieldError, string> = {
  required: "Enter your email address.",
  invalid: "Enter a valid email address, for example name@example.com.",
  too_long: `Email addresses can be at most ${LIMITS.emailMaxLength} characters long.`,
};
const TERMS_MESSAGE = `Please confirm you're ${operator.minimumAge} or older and agree to the Terms.`;
const OUTDATED_MESSAGE = "This page is out of date. Reload it and try again.";
const GENERIC_MESSAGE = "Something went wrong. Please try again.";

/** The pages named in the consent wording. The wording itself comes from src/content/legal.ts. */
const TERMS_LINKS = { Terms: ROUTES.terms };
const FOOTNOTE_LINKS = {
  "Email preferences": ROUTES.preferences,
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

/**
 * A sentence from src/content/legal.ts, word for word, with the named pages
 * turned into links. They open in a new tab, so reading a document does not
 * throw away what is typed in the form.
 */
function LinkedSentence({
  text,
  links,
  hintId,
}: {
  text: string;
  links: Record<string, string>;
  hintId: string;
}): ReactNode {
  const pattern = new RegExp(`(${Object.keys(links).join("|")})`);
  return text.split(pattern).map((part, index) => {
    const href = links[part];
    if (!href) return part;
    return (
      <a key={index} href={href} target="_blank" rel="noopener" aria-describedby={hintId}>
        {part}
      </a>
    );
  });
}

/**
 * Who runs the list, built from the operator details. Only the parts the owner
 * has filled in are shown; without a legal name there is nothing honest to say.
 */
function Identification() {
  if (isTodo(operator.legalName)) return null;
  const address = isTodo(operator.postalAddress) ? null : operator.postalAddress;
  const email = isTodo(operator.contactEmail) ? null : operator.contactEmail;
  return (
    <p className="hint signup-card-operator">
      {operator.brandName} is run by {operator.legalName}
      {address ? `, ${address}` : null}
      {email ? (
        <>
          {" · "}
          <a href={`mailto:${email}`}>{email}</a>
        </>
      ) : null}
      .
    </p>
  );
}

/**
 * The sign-up card. Without JavaScript it is a plain form that posts to the API,
 * which answers with a redirect. With JavaScript the same fields are sent as JSON
 * and the card shows the outcome in place. The address is kept in memory only
 * for as long as the result is on screen.
 *
 * `source` is recorded with the sign-up so the owner can tell which page it came from.
 */
export function WaitlistCard({ source = "home" }: { source?: string }) {
  const id = useId();
  const emailId = `${id}-email`;
  const emailErrorId = `${id}-email-error`;
  const statementId = `${id}-statement`;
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
      source,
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

  const result = joined ? signupCard[joined.status === "confirmation_sent" ? "sent" : "joined"] : null;

  return (
    <div className="signup-card" data-state={joined ? "result" : "form"}>
      {joined && result ? (
        <div className="signup-card-grid" key="result">
          <div className="signup-card-intro">
            <p className="signup-card-label">{result.label}</p>
            <h2 className="signup-card-title" ref={headingRef} tabIndex={-1}>
              {result.heading}
            </h2>
          </div>
          <div className="signup-result">
            <p className="signup-result-text" role="status">
              {result.before}
              <strong className="signup-address">{joined.email}</strong>
              {result.after}
            </p>
            <Button type="button" variant="secondary" className="button-block" onClick={startOver}>
              <RollText>{signupCard.startOver}</RollText>
            </Button>
          </div>
        </div>
      ) : (
        <div className="signup-card-grid" key="form">
          <div className="signup-card-intro">
            <p className="signup-card-label">{signupCard.label}</p>
            <h2 className="signup-card-title">{signupCard.heading}</h2>
            <p className="signup-card-statement" id={statementId}>
              {signupCard.statement}
            </p>
            <Identification />
          </div>

          <form
            ref={formRef}
            className="signup-form"
            method="post"
            action={WAITLIST_ENDPOINT}
            // The browser's own validation stays on until this component can show its inline messages.
            noValidate={hydrated}
            onSubmit={handleSubmit}
          >
            <div className="field signup-field">
              <label className="field-label" htmlFor={emailId}>
                {signupCard.emailLabel}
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
                placeholder={signupCard.emailPlaceholder}
                required
                maxLength={LIMITS.emailMaxLength}
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={
                  fieldErrors.email ? `${emailErrorId} ${statementId}` : statementId
                }
                onChange={() => clearFieldError("email")}
              />
              {fieldErrors.email ? (
                <p className="field-error" id={emailErrorId}>
                  {fieldErrors.email}
                </p>
              ) : null}
            </div>

            <div className="signup-checks">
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
                  <LinkedSentence text={consent.terms} links={TERMS_LINKS} hintId={newTabHintId} />
                </label>
                {fieldErrors.terms ? (
                  <p className="field-error" id={termsErrorId}>
                    {fieldErrors.terms}
                  </p>
                ) : null}
              </div>
            </div>

            <input type="hidden" name={FIELD.consentVersion} value={CONSENT_VERSION} />
            <input type="hidden" name={FIELD.source} value={source} />

            {/* A trap for bots that fill in every field. People never see or reach it. */}
            <div className="trap" aria-hidden="true">
              <label htmlFor={trapId}>Leave this field empty</label>
              <input
                type="text"
                id={trapId}
                name={FIELD.honeypot}
                tabIndex={-1}
                autoComplete="off"
              />
            </div>

            {formMessage ? <Notice tone="error">{formMessage}</Notice> : null}

            <div className="signup-submit">
              <Button type="submit" className="button-block" disabled={submitting}>
                <RollText>{submitting ? signupCard.submitting : signupCard.submit}</RollText>
              </Button>
              <p className="hint signup-footnote">
                <LinkedSentence
                  text={consent.footnote}
                  links={FOOTNOTE_LINKS}
                  hintId={newTabHintId}
                />
              </p>
            </div>

            <span id={newTabHintId} hidden>
              {signupCard.newTabHint}
            </span>
          </form>
        </div>
      )}

      {/* Always in the page, so the change of text is announced. */}
      <p className="visually-hidden" role="status">
        {submitting ? "Joining the waitlist…" : ""}
      </p>
    </div>
  );
}
