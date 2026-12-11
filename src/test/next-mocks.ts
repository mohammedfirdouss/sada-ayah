import { SESSION_COOKIE, signSession } from "@/auth/staff";
import { createPgliteClient, type SqlClient } from "@/store/db";
import { staffName } from "@/domain/types";

/** Test-only stand-ins for the Next request scope, wired in with vi.mock in each test file. */

export const TEST_SECRET = "test-session-secret-".padEnd(40, "x");
export const TEST_STAFF = [
  { name: "Judge", can: ["upload", "review"], passcode: "judge-test-passcode" },
  { name: "Musa", can: ["upload"], passcode: "musa-test-passcode-" },
  { name: "Amina", can: ["review"], passcode: "amina-test-passcode" },
] as const;

export const staffEnv = {
  STAFF_PASSCODES: JSON.stringify(TEST_STAFF),
  SESSION_SECRET: TEST_SECRET,
};

export const cookieJar = new Map<string, string>();

export function signInAs(name: (typeof TEST_STAFF)[number]["name"] | null) {
  cookieJar.clear();
  if (name) cookieJar.set(SESSION_COOKIE, signSession(staffName(name), TEST_SECRET, Math.floor(Date.now() / 1000)));
}

export const requestHeaders = new Headers();

export const headersMock = {
  headers: async () => requestHeaders,
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
};

export class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

export const navigationMock = {
  redirect: (url: string): never => {
    throw new RedirectSignal(url);
  },
  notFound: (): never => {
    throw new Error("notFound");
  },
};

export const revalidated: string[] = [];
export const cacheMock = {
  revalidatePath: (path: string, type?: string) => void revalidated.push(type ? `${path} (${type})` : path),
  refresh: () => void revalidated.push("refresh()"),
  io: async () => {},
};

let client: Promise<SqlClient> | null = null;
export function testClient(): Promise<SqlClient> {
  client ??= createPgliteClient();
  return client;
}

/** `after()` callbacks run once the test settles them, standing in for "after the response". */
export const afterTasks: Promise<unknown>[] = [];
export const serverMock = {
  after: (task: () => unknown) => void afterTasks.push(Promise.resolve().then(task)),
};
export async function settleAfter(): Promise<void> {
  while (afterTasks.length > 0) await afterTasks.shift();
}
