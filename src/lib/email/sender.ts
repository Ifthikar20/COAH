import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { getConfig, type AppConfig, type EmailConfig } from "@/lib/config";
import { devDataDir } from "@/lib/data-dir";
import { redactEmails } from "@/lib/log";
import { maskEmail } from "@/lib/validation";
import { EmailSendError, type EmailSender, type OutgoingEmail } from "./types";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
/**
 * Resend turns away API calls that carry no User-Agent (HTTP 403), and not
 * every runtime's fetch adds one. Its SDKs send their own; this is ours.
 */
const USER_AGENT = "coah-site/1.0";
const SEND_TIMEOUT_MS = 10_000;
const ERROR_BODY_MAX_LENGTH = 300;

/** Sends through the Resend HTTP API. */
export function createResendSender(config: EmailConfig): EmailSender {
  return {
    kind: "resend",
    async send(message) {
      let response: Response;
      try {
        response = await fetch(RESEND_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
            ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
          },
          body: JSON.stringify({
            from: config.from,
            to: [message.to],
            subject: message.subject,
            html: message.html,
            text: message.text,
            ...(config.replyTo ? { reply_to: config.replyTo } : {}),
            ...(message.headers ? { headers: message.headers } : {}),
            tags: [{ name: "category", value: message.category }],
          }),
          // Sending an email is an action, never something to answer from a cache.
          cache: "no-store",
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
      } catch (error) {
        // Only the kind of failure is reported. The error object itself is not
        // passed on, because it belongs to a request that carries the API key.
        throw new EmailSendError(`Could not reach the email provider (${failureKind(error)}).`);
      }

      const body = await response.text().catch(() => "");
      if (!response.ok) {
        throw new EmailSendError(`The email provider rejected the message (HTTP ${response.status}).`, {
          status: response.status,
          // The provider may quote the recipient back; that must not end up in a log.
          body: redactEmails(body).slice(0, ERROR_BODY_MAX_LENGTH),
        });
      }
    },
  };
}

function failureKind(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? `${error.name}, ${cause.code}` : error.name;
}

/**
 * Development stand-in for a real provider: shows the message in the terminal
 * (the links in the text are how you click through a confirmation locally) and
 * saves the complete message, HTML included, to the outbox directory.
 */
export function createConsoleSender(
  outboxDir: string = path.join(devDataDir(), "outbox"),
): EmailSender {
  return {
    kind: "console",
    async send(message) {
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const file = path.join(outboxDir, `${timestamp}-${message.category}.json`);

      console.info(
        [
          "",
          `[email] ${message.category} to ${maskEmail(message.to)}`,
          `[email] subject: ${message.subject}`,
          `[email] full message: ${file}`,
          "",
          message.text,
          "",
        ].join("\n"),
      );

      try {
        await fs.mkdir(outboxDir, { recursive: true });
        await fs.writeFile(file, `${JSON.stringify(message, null, 2)}\n`, "utf8");
      } catch (error) {
        throw new EmailSendError(`Could not write the message to the outbox (${failureKind(error)}).`);
      }
    },
  };
}

export type MemorySender = EmailSender & {
  readonly kind: "memory";
  /** Every message accepted so far, oldest first. */
  readonly sent: OutgoingEmail[];
  /** While true, `send` rejects the way a provider outage would, and records nothing. */
  failing: boolean;
};

/** Keeps messages in memory. For tests. */
export function createMemorySender(): MemorySender {
  const sender: MemorySender = {
    kind: "memory",
    sent: [],
    failing: false,
    async send(message) {
      if (sender.failing) throw new EmailSendError("The memory sender was told to fail.");
      sender.sent.push(message);
    },
  };
  return sender;
}

/**
 * The sender for this deployment. `null` means no email can be sent, which
 * puts sign-ups in single opt-in mode (addresses are added without confirmation).
 */
export function getEmailSender(
  config: Pick<AppConfig, "email" | "isProduction"> = getConfig(),
): EmailSender | null {
  if (config.email) return createResendSender(config.email);
  if (!config.isProduction) return createConsoleSender();
  return null;
}
