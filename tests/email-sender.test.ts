import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { EmailConfig } from "@/lib/config";
import {
  createConsoleSender,
  createMemorySender,
  createResendSender,
  getEmailSender,
} from "@/lib/email/sender";
import { EmailSendError, type OutgoingEmail } from "@/lib/email/types";

const API_KEY = "re_test_SECRETKEY123";

const config: EmailConfig = {
  provider: "resend",
  apiKey: API_KEY,
  from: "Core of a Human <hello@coah.test>",
  replyTo: null,
};

const message: OutgoingEmail = {
  to: "ada@example.com",
  category: "welcome",
  subject: "You're on the list",
  html: "<p>Hello</p>",
  text: "Hello\nhttps://coah.test/preferences?token=abc.def",
  headers: {
    "List-Unsubscribe": "<https://coah.test/api/unsubscribe?token=abc.def>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
  idempotencyKey: "welcome/123/456",
};

/** Catches the error so its properties can be inspected. */
async function failure(promise: Promise<unknown>): Promise<EmailSendError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(EmailSendError);
    return error as EmailSendError;
  }
  throw new Error("Expected the send to fail.");
}

describe("Resend sender", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ id: "email_123" }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const lastRequest = (): { url: string; init: RequestInit; body: Record<string, unknown> } => {
    const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    return { url: String(url), init: init ?? {}, body: JSON.parse(String(init?.body)) };
  };

  it("posts the message to the Resend API", async () => {
    const sender = createResendSender(config);
    expect(sender.kind).toBe("resend");

    await sender.send(message);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { url, init, body } = lastRequest();
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "coah-site/1.0",
      "Idempotency-Key": "welcome/123/456",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(body).toEqual({
      from: "Core of a Human <hello@coah.test>",
      to: ["ada@example.com"],
      subject: "You're on the list",
      html: "<p>Hello</p>",
      text: "Hello\nhttps://coah.test/preferences?token=abc.def",
      headers: message.headers,
      tags: [{ name: "category", value: "welcome" }],
    });
  });

  it("always identifies itself: Resend refuses API calls without a User-Agent", async () => {
    await createResendSender(config).send(message);

    const userAgent = new Headers(lastRequest().init.headers).get("user-agent");
    expect(userAgent).toMatch(/^[\w-]+\/\d+(\.\d+)*$/);
  });

  it("adds reply_to only when one is configured", async () => {
    await createResendSender({ ...config, replyTo: "team@coah.test" }).send(message);
    expect(lastRequest().body.reply_to).toBe("team@coah.test");

    await createResendSender(config).send(message);
    expect(lastRequest().body).not.toHaveProperty("reply_to");
  });

  it("leaves out the optional parts a message does not have", async () => {
    const bare: OutgoingEmail = {
      to: "ada@example.com",
      category: "confirm",
      subject: "Confirm",
      html: "<p>Confirm</p>",
      text: "Confirm",
    };

    await createResendSender(config).send(bare);

    const { init, body } = lastRequest();
    expect(init.headers).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "coah-site/1.0",
    });
    expect(body).not.toHaveProperty("headers");
    expect(body.tags).toEqual([{ name: "category", value: "confirm" }]);
  });

  it("fails with the status and a shortened, address-free response when Resend refuses", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        {
          statusCode: 422,
          name: "validation_error",
          message: `Invalid \`to\` field: ada@example.com is not allowed. ${"x".repeat(1000)}`,
        },
        { status: 422 },
      ),
    );

    const error = await failure(createResendSender(config).send(message));

    expect(error.message).toBe("The email provider rejected the message (HTTP 422).");
    expect(error.details?.status).toBe(422);
    expect(error.details?.body).toContain("validation_error");
    expect(error.details?.body).toHaveLength(300);
    expect(error.details?.body).not.toContain("ada@example.com");
    expect(JSON.stringify([error.message, error.details])).not.toContain(API_KEY);
  });

  it("treats every non-2xx answer as a failure", async () => {
    for (const status of [400, 401, 403, 429, 500, 503]) {
      fetchMock.mockResolvedValue(new Response("nope", { status }));
      const error = await failure(createResendSender(config).send(message));
      expect(error.details?.status).toBe(status);
    }
  });

  it("fails without leaking anything when the network is down", async () => {
    fetchMock.mockRejectedValue(
      Object.assign(new TypeError(`fetch failed for Bearer ${API_KEY}`), {
        cause: { code: "ECONNREFUSED" },
      }),
    );

    const error = await failure(createResendSender(config).send(message));

    expect(error.message).toBe("Could not reach the email provider (TypeError, ECONNREFUSED).");
    expect(error.details).toBeUndefined();
    expect(error.message).not.toContain(API_KEY);
  });

  it("fails when the request times out", async () => {
    fetchMock.mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));

    const error = await failure(createResendSender(config).send(message));

    expect(error.message).toBe("Could not reach the email provider (TimeoutError).");
  });

  it("gives up after ten seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await createResendSender(config).send(message);
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });
});

describe("console sender", () => {
  let outbox: string;
  let info: MockInstance<typeof console.info>;

  beforeEach(async () => {
    outbox = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "coah-outbox-")), "nested", "outbox");
    info = vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(async () => {
    info.mockRestore();
    await fs.rm(path.resolve(outbox, "..", ".."), { recursive: true, force: true });
  });

  it("prints the masked recipient, the subject and the text with its links", async () => {
    const sender = createConsoleSender(outbox);
    expect(sender.kind).toBe("console");

    await sender.send(message);

    const printed = info.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(printed).toContain("welcome to a•••@example.com");
    expect(printed).toContain("subject: You're on the list");
    expect(printed).toContain("https://coah.test/preferences?token=abc.def");
    expect(printed).not.toContain("ada@example.com");
  });

  it("saves the complete message as JSON, creating the outbox if needed", async () => {
    await createConsoleSender(outbox).send(message);

    const files = await fs.readdir(outbox);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-welcome\.json$/);
    const saved: unknown = JSON.parse(await fs.readFile(path.join(outbox, files[0]), "utf8"));
    expect(saved).toEqual(message);
  });

  it("reports a failure when the outbox cannot be written", async () => {
    // A file where the directory should be.
    const blocked = path.resolve(outbox, "..", "blocked");
    await fs.mkdir(path.dirname(blocked), { recursive: true });
    await fs.writeFile(blocked, "not a directory");

    await expect(createConsoleSender(path.join(blocked, "outbox")).send(message)).rejects.toBeInstanceOf(
      EmailSendError,
    );
  });
});

describe("memory sender", () => {
  it("keeps what it is sent, in order", async () => {
    const sender = createMemorySender();
    expect(sender.kind).toBe("memory");

    await sender.send(message);
    await sender.send({ ...message, category: "manage_link" });

    expect(sender.sent.map((sent) => sent.category)).toEqual(["welcome", "manage_link"]);
  });

  it("can be told to fail, and then records nothing", async () => {
    const sender = createMemorySender();
    sender.failing = true;

    await expect(sender.send(message)).rejects.toBeInstanceOf(EmailSendError);
    expect(sender.sent).toHaveLength(0);

    sender.failing = false;
    await sender.send(message);
    expect(sender.sent).toHaveLength(1);
  });
});

describe("getEmailSender", () => {
  it("uses Resend when email is configured", () => {
    expect(getEmailSender({ email: config, isProduction: true })?.kind).toBe("resend");
    expect(getEmailSender({ email: config, isProduction: false })?.kind).toBe("resend");
  });

  it("falls back to the console in development", () => {
    expect(getEmailSender({ email: null, isProduction: false })?.kind).toBe("console");
  });

  it("has no sender in production without configuration, which means single opt-in", () => {
    expect(getEmailSender({ email: null, isProduction: true })).toBeNull();
  });
});
