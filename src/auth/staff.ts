import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { staffName, type StaffName } from "../domain/types";

export type Capability = "upload" | "review";
const CAPABILITIES: readonly Capability[] = ["upload", "review"];

export type StaffMember = { readonly name: StaffName; readonly can: readonly Capability[] };

export type StaffDirectory = {
  byPasscode(passcode: string): StaffMember | null;
  byName(name: string): StaffMember | null;
};

export type StaffConfig =
  | { readonly kind: "ok"; readonly directory: StaffDirectory; readonly secret: string }
  /** `reason` is safe to show: it never echoes a passcode or the secret. */
  | { readonly kind: "unconfigured"; readonly reason: string };

export const MIN_PASSCODE_CHARS = 16;
export const MIN_SECRET_CHARS = 32;

/**
 * STAFF_PASSCODES is a JSON list of {name, can: ["upload" | "review"], passcode}. SESSION_SECRET
 * signs the cookie. Missing or invalid config fails closed: staff pages say sign-in is not
 * configured and public pages are unaffected.
 */
export function loadStaffConfig(env: Readonly<Record<string, string | undefined>>): StaffConfig {
  const unconfigured = (reason: string): StaffConfig => ({ kind: "unconfigured", reason });
  const secret = env.SESSION_SECRET ?? "";
  if (!env.STAFF_PASSCODES) return unconfigured("STAFF_PASSCODES is not set.");
  if (secret.length < MIN_SECRET_CHARS) {
    return unconfigured(`SESSION_SECRET must be at least ${MIN_SECRET_CHARS} characters.`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(env.STAFF_PASSCODES);
  } catch {
    return unconfigured("STAFF_PASSCODES is not valid JSON.");
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return unconfigured("STAFF_PASSCODES must be a non-empty JSON list.");
  }

  const entries: { member: StaffMember; digest: Buffer }[] = [];
  for (const [i, item] of raw.entries()) {
    const { name, can, passcode } = (item ?? {}) as Record<string, unknown>;
    const where = `STAFF_PASSCODES entry ${i + 1}`;
    if (typeof name !== "string" || !name.trim() || name.trim().length > 60) {
      return unconfigured(`${where} needs a name of 1 to 60 characters.`);
    }
    if (
      !Array.isArray(can) ||
      can.length === 0 ||
      !can.every((c): c is Capability => CAPABILITIES.includes(c as Capability))
    ) {
      return unconfigured(`${where} needs "can" with "upload" and/or "review".`);
    }
    if (typeof passcode !== "string" || passcode.length < MIN_PASSCODE_CHARS) {
      return unconfigured(`${where} needs a passcode of at least ${MIN_PASSCODE_CHARS} characters.`);
    }
    const member = { name: staffName(name), can: [...new Set(can)] };
    const digest = sha256(passcode);
    if (entries.some((e) => e.member.name === member.name || e.digest.equals(digest))) {
      return unconfigured(`${where} repeats another entry's name or passcode.`);
    }
    entries.push({ member, digest });
  }

  return {
    kind: "ok",
    secret,
    directory: {
      byPasscode(passcode) {
        // Compare against every entry, without an early exit, so timing does not reveal a match.
        const digest = sha256(passcode);
        let found: StaffMember | null = null;
        for (const entry of entries) {
          if (timingSafeEqual(entry.digest, digest)) found = entry.member;
        }
        return found;
      },
      byName(name) {
        return entries.find((e) => e.member.name === name)?.member ?? null;
      },
    },
  };
}

export const SESSION_COOKIE = "sa_staff";
export const SESSION_TTL_SEC = 7 * 24 * 3600;

/** `base64url(JSON{n, exp}).base64url(HMAC-SHA256)`. Holds only the name; capabilities are looked up per request. */
export function signSession(name: StaffName, secret: string, nowSec: number): string {
  const payload = Buffer.from(JSON.stringify({ n: name, exp: nowSec + SESSION_TTL_SEC })).toString("base64url");
  return `${payload}.${mac(payload, secret)}`;
}

export function verifySession(cookie: string, secret: string, nowSec: number): string | null {
  const [payload, signature, extra] = cookie.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(mac(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { n, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof n !== "string" || typeof exp !== "number" || exp <= nowSec) return null;
    return n;
  } catch {
    return null;
  }
}

export function can(member: StaffMember, capability: Capability): boolean {
  return member.can.includes(capability);
}

/**
 * A same-site path to return to after sign-in; anything else becomes the review queue. Browsers
 * drop tabs and newlines from URLs, so "/\t/evil.example" would become "//evil.example".
 */
export function safeNextPath(value: unknown): string {
  return typeof value === "string" && /^\/(?![/\\])/.test(value) && !/[\s\\\x00-\x1f\x7f]/.test(value)
    ? value
    : "/review";
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function mac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}
