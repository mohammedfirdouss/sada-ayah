import { describe, expect, it } from "vitest";
import { staffName } from "../domain/types";
import { loadStaffConfig, safeNextPath, SESSION_TTL_SEC, signSession, verifySession } from "./staff";

const SECRET = "s".repeat(32);
const entries = [
  { name: "Judge", can: ["upload", "review"], passcode: "judge-passcode-0001" },
  { name: "Musa", can: ["upload"], passcode: "musa-passcode-00002" },
];
const env = (list: unknown = entries, secret = SECRET) => ({
  STAFF_PASSCODES: JSON.stringify(list),
  SESSION_SECRET: secret,
});

describe("loadStaffConfig", () => {
  it("looks staff up by passcode and by name", () => {
    const config = loadStaffConfig(env());
    if (config.kind !== "ok") throw new Error(config.reason);
    expect(config.directory.byPasscode("judge-passcode-0001")).toEqual({ name: "Judge", can: ["upload", "review"] });
    expect(config.directory.byPasscode("judge-passcode-0002")).toBeNull();
    expect(config.directory.byPasscode("")).toBeNull();
    expect(config.directory.byName("Musa")?.can).toEqual(["upload"]);
    expect(config.directory.byName("Nobody")).toBeNull();
  });

  it.each([
    ["no passcodes", {}],
    ["short secret", env(entries, "short")],
    ["bad JSON", { STAFF_PASSCODES: "[", SESSION_SECRET: SECRET }],
    ["empty list", env([])],
    ["short passcode", env([{ name: "A", can: ["review"], passcode: "short" }])],
    ["unknown capability", env([{ name: "A", can: ["admin"], passcode: "a".repeat(16) }])],
    ["duplicate passcode", env([{ name: "A", can: ["review"], passcode: "a".repeat(16) }, { name: "B", can: ["review"], passcode: "a".repeat(16) }])],
  ])("fails closed on %s without echoing secrets", (_name, input) => {
    const config = loadStaffConfig(input);
    expect(config.kind).toBe("unconfigured");
    if (config.kind === "unconfigured") {
      expect(config.reason).not.toContain("a".repeat(16));
      expect(config.reason).not.toContain(SECRET);
    }
  });
});

describe("session cookie", () => {
  const now = 1_800_000_000;
  const cookie = signSession(staffName("Judge"), SECRET, now);

  it("round-trips the name until it expires", () => {
    expect(verifySession(cookie, SECRET, now + 60)).toBe("Judge");
    expect(verifySession(cookie, SECRET, now + SESSION_TTL_SEC)).toBeNull();
  });

  it("rejects a tampered payload, a wrong secret and junk", () => {
    const [payload, sig] = cookie.split(".");
    const forged = Buffer.from(JSON.stringify({ n: "Admin", exp: now + 999 })).toString("base64url");
    expect(verifySession(`${forged}.${sig}`, SECRET, now)).toBeNull();
    expect(verifySession(`${payload}.${sig}`, "t".repeat(32), now)).toBeNull();
    expect(verifySession("junk", SECRET, now)).toBeNull();
    expect(verifySession(`${cookie}.x`, SECRET, now)).toBeNull();
  });
});

it("only returns to same-site paths after sign-in", () => {
  expect(safeNextPath("/review/lec_1")).toBe("/review/lec_1");
  expect(safeNextPath("//evil.example")).toBe("/review");
  expect(safeNextPath("/\\evil.example")).toBe("/review");
  expect(safeNextPath("https://evil.example")).toBe("/review");
  expect(safeNextPath("/\t/evil.example")).toBe("/review");
  expect(safeNextPath("/\n/evil.example")).toBe("/review");
  expect(safeNextPath("/review/a\\b")).toBe("/review");
  expect(safeNextPath("/upload?uploaded=1")).toBe("/upload?uploaded=1");
  expect(safeNextPath(null)).toBe("/review");
});
