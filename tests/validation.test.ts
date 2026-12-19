import { describe, expect, it } from "vitest";
import { CONSENT_VERSION } from "@/content/legal";
import { cleanText, maskEmail, normalizeEmail } from "@/lib/validation";
import { FIELD, LIMITS } from "@/lib/waitlist/contract";
import { isChecked, parseSignup } from "@/lib/waitlist/request";

describe("normalizeEmail", () => {
  const valid: Array<[input: string, normalised: string]> = [
    ["ada@example.com", "ada@example.com"],
    ["  Ada@Example.COM \n", "ada@example.com"],
    ["first.last@example.co.uk", "first.last@example.co.uk"],
    // Plus-tags and dots are part of the address and are kept as typed.
    ["ada+news@example.com", "ada+news@example.com"],
    ["a.d.a@example.com", "a.d.a@example.com"],
    ["a@b.co", "a@b.co"],
    ["o'brien@example.ie", "o'brien@example.ie"],
    ["user_name-1@sub-domain.example.org", "user_name-1@sub-domain.example.org"],
    ["!#$%&'*+/=?^_`{|}~-@example.com", "!#$%&'*+/=?^_`{|}~-@example.com"],
    ["x@xn--bcher-kva.example", "x@xn--bcher-kva.example"],
    // International addresses.
    ["jörg@bücher.de", "jörg@bücher.de"],
    ["用户@例子.广告", "用户@例子.广告"],
    ["संपर्क@उदाहरण.भारत", "संपर्क@उदाहरण.भारत"],
    // Decomposed input is stored composed (NFC): "e" + combining acute becomes "é".
    ["rene\u0301@example.com", "ren\u00e9@example.com"],
    ["1234567890@example.com", "1234567890@example.com"],
    ["a@123.example", "a@123.example"],
    ["a@b.c2", "a@b.c2"],
    [`${"a".repeat(64)}@example.com`, `${"a".repeat(64)}@example.com`],
    [`a@${"b".repeat(63)}.com`, `a@${"b".repeat(63)}.com`],
  ];

  it.each(valid)("accepts %j", (input, normalised) => {
    expect(normalizeEmail(input)).toEqual({ ok: true, email: normalised });
  });

  const required: unknown[] = ["", "   ", "\n\t", undefined, null, 42, true, {}, ["a@b.co"]];

  it.each(required)("asks for an address when given %j", (input) => {
    expect(normalizeEmail(input)).toEqual({ ok: false, reason: "required" });
  });

  const invalid: string[] = [
    "plainaddress",
    "@example.com",
    "ada@",
    "ada@@example.com",
    "ada@b@example.com",
    // Whitespace and invisible characters.
    "ada lovelace@example.com",
    "ada@exa mple.com",
    "ada\t@example.com",
    "ada@example.com\r\nbcc: victim@example.com",
    "ada\u0000@example.com",
    "ada\u200b@example.com",
    "ada\u202e@example.com",
    "ada@example\u00ad.com",
    "ada\ud83d@example.com",
    // Dots.
    ".ada@example.com",
    "ada.@example.com",
    "a..da@example.com",
    "ada@.example.com",
    "ada@example.com.",
    "ada@example..com",
    // Domains.
    "ada@localhost",
    "ada@example",
    "ada@-example.com",
    "ada@example-.com",
    "ada@exam_ple.com",
    "ada@exa!mple.com",
    "ada@example.c",
    "ada@example.123",
    "ada@192.168.1.1",
    "ada@[192.168.1.1]",
    "ada@example.com:25",
    "ada@example.com/path",
    `a@${"b".repeat(64)}.com`,
    // Local part too long.
    `${"a".repeat(65)}@example.com`,
    // Characters that structure mail headers.
    "ada,bob@example.com",
    "ada;bob@example.com",
    "ada<bob@example.com",
    "<ada@example.com>",
    "Ada Lovelace <ada@example.com>",
    '"ada"@example.com',
    "ada(comment)@example.com",
    "ada:bob@example.com",
    "ada\\bob@example.com",
    "ada[1]@example.com",
  ];

  it.each(invalid)("rejects %j", (input) => {
    expect(normalizeEmail(input)).toEqual({ ok: false, reason: "invalid" });
  });

  it("allows 254 characters and no more", () => {
    const domain = `${"d".repeat(63)}.${"e".repeat(63)}.${"f".repeat(57)}.com`;
    const atLimit = `${"a".repeat(64)}@${domain}`;
    expect(atLimit).toHaveLength(LIMITS.emailMaxLength);
    expect(normalizeEmail(atLimit)).toEqual({ ok: true, email: atLimit });

    const overLimit = `${"a".repeat(64)}@d${domain}`;
    expect(overLimit).toHaveLength(LIMITS.emailMaxLength + 1);
    expect(normalizeEmail(overLimit)).toEqual({ ok: false, reason: "too_long" });
    expect(normalizeEmail(`${"a".repeat(5000)}@example.com`)).toEqual({ ok: false, reason: "too_long" });
  });

  it("measures the length after trimming", () => {
    expect(normalizeEmail(`${" ".repeat(300)}ada@example.com${" ".repeat(300)}`)).toEqual({
      ok: true,
      email: "ada@example.com",
    });
  });
});

describe("maskEmail", () => {
  it("keeps the first character and the domain", () => {
    expect(maskEmail("jane@example.com")).toBe("j•••@example.com");
    expect(maskEmail("j@example.com")).toBe("j•••@example.com");
    expect(maskEmail("zoë.q@bücher.de")).toBe("z•••@bücher.de");
  });

  it("does not split a character that takes two code units", () => {
    expect(maskEmail("😀smile@example.com")).toBe("😀•••@example.com");
  });
});

describe("cleanText", () => {
  it("removes control and invisible characters, then trims and cuts", () => {
    expect(cleanText("  home \n", 64)).toBe("home");
    expect(cleanText("ho\u0000me\u200b\u202e\r\n", 64)).toBe("home");
    expect(cleanText("abcdef", 3)).toBe("abc");
  });

  it("never cuts a character in half or leaves half of one behind", () => {
    expect(cleanText("a😀b", 2)).toBe("a😀");
    expect(cleanText("a\ud83db", 64)).toBe("ab");
  });

  it("returns null for nothing, and for things that are not text", () => {
    for (const input of ["", "   ", "\u0000\u200b", undefined, null, 5, {}, ["home"]]) {
      expect(cleanText(input, 64)).toBeNull();
    }
  });
});

describe("parseSignup", () => {
  const good = {
    [FIELD.email]: " Ada@Example.com ",
    [FIELD.terms]: true,
    [FIELD.newsletter]: false,
    [FIELD.consentVersion]: CONSENT_VERSION,
    [FIELD.source]: "home",
  };

  it("accepts a JSON-style request", () => {
    expect(parseSignup(good)).toEqual({
      kind: "valid",
      request: {
        email: "ada@example.com",
        newsletter: false,
        consentVersion: CONSENT_VERSION,
        source: "home",
      },
    });
  });

  it("accepts a form-style request, where ticked boxes arrive as \"on\"", () => {
    const form = { ...good, [FIELD.terms]: "on", [FIELD.newsletter]: "on", [FIELD.honeypot]: "" };
    expect(parseSignup(form)).toMatchObject({ kind: "valid", request: { newsletter: true } });
  });

  it("reads checkboxes strictly: only an explicit yes counts", () => {
    for (const yes of [true, "on", "true"]) expect(isChecked(yes)).toBe(true);
    for (const no of [false, "off", "false", "", "1", 1, "yes", "ON", null, undefined, {}, []]) {
      expect(isChecked(no)).toBe(false);
    }
    // The newsletter is never assumed.
    for (const no of [undefined, "", "yes", 1, "false"]) {
      expect(parseSignup({ ...good, [FIELD.newsletter]: no })).toMatchObject({
        kind: "valid",
        request: { newsletter: false },
      });
    }
  });

  it("requires the terms box", () => {
    for (const terms of [false, undefined, "", "off", "yes", 1]) {
      expect(parseSignup({ ...good, [FIELD.terms]: terms })).toEqual({
        kind: "invalid",
        fields: { terms: "required" },
      });
    }
  });

  it("requires the consent wording the server currently records", () => {
    for (const version of ["2020-01-01", "", undefined, null, 20261219]) {
      expect(parseSignup({ ...good, [FIELD.consentVersion]: version })).toEqual({
        kind: "invalid",
        fields: { consentVersion: "invalid" },
      });
    }
  });

  it("reports every problem at once", () => {
    expect(parseSignup({})).toEqual({
      kind: "invalid",
      fields: { email: "required", terms: "required", consentVersion: "invalid" },
    });
    expect(parseSignup({ ...good, [FIELD.email]: "nope" })).toEqual({
      kind: "invalid",
      fields: { email: "invalid" },
    });
    expect(parseSignup({ ...good, [FIELD.email]: `${"a".repeat(300)}@example.com` })).toEqual({
      kind: "invalid",
      fields: { email: "too_long" },
    });
  });

  it("cleans the optional source and limits its length", () => {
    const parse = (source: unknown) => {
      const result = parseSignup({ ...good, [FIELD.source]: source });
      return result.kind === "valid" ? result.request.source : result;
    };
    expect(parse("  footer\u0000\r\n ")).toBe("footer");
    expect(parse("s".repeat(200))).toBe("s".repeat(LIMITS.sourceMaxLength));
    expect(parse(undefined)).toBeNull();
    expect(parse("")).toBeNull();
    expect(parse(42)).toBeNull();
  });

  it("spots a filled honeypot before anything else", () => {
    expect(parseSignup({ ...good, [FIELD.honeypot]: "Acme Ltd" })).toEqual({ kind: "bot" });
    // Even when the rest of the request is invalid: a bot gets no hints.
    expect(parseSignup({ [FIELD.honeypot]: "x" })).toEqual({ kind: "bot" });
    // An empty or blank honeypot is what a real visitor sends.
    expect(parseSignup({ ...good, [FIELD.honeypot]: "  " })).toMatchObject({ kind: "valid" });
  });
});
