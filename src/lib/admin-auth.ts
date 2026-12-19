import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** Sent with every 401 so a browser asks for the password. */
export const ADMIN_AUTH_CHALLENGE = 'Basic realm="Core of a Human admin", charset="UTF-8"';

/**
 * The password from an `Authorization: Basic …` header, or null when the
 * request carries no usable credentials. The user name is ignored: there is
 * one admin password and nothing else to tell users apart.
 */
export function basicAuthPassword(header: string | null): string | null {
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})\s*$/i.exec(header ?? "");
  if (!match) return null;
  const credentials = Buffer.from(match[1], "base64").toString("utf8");
  const colon = credentials.indexOf(":");
  return colon === -1 ? null : credentials.slice(colon + 1);
}

/**
 * Both values are hashed before they are compared: timingSafeEqual needs
 * inputs of equal length, and after hashing the time taken says nothing about
 * the real password, not even its length.
 */
export function passwordMatches(presented: string, expected: string): boolean {
  const digest = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(presented), digest(expected));
}
