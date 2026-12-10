import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can, loadStaffConfig, SESSION_COOKIE, verifySession, type Capability, type StaffMember } from "./staff";

export function staffConfig() {
  return loadStaffConfig(process.env);
}

/** Never throws. Null when signed out, the cookie is bad or expired, or the name left STAFF_PASSCODES. */
export async function currentStaff(): Promise<StaffMember | null> {
  // Read the request first so a staff page is never prerendered with the build's environment.
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const config = staffConfig();
  if (config.kind !== "ok" || !cookie) return null;
  await io();
  const name = verifySession(cookie, config.secret, Math.floor(Date.now() / 1000));
  return name ? config.directory.byName(name) : null;
}

/**
 * Every server action and staff page calls this itself, because render-time gating is not a
 * security boundary. Without the capability it sends the person to sign in, where the page says
 * who they are signed in as and what they lack.
 */
export async function requireStaff(capability: Capability, nextPath: string): Promise<StaffMember> {
  const staff = await currentStaff();
  if (!staff || !can(staff, capability)) {
    redirect(`/signin?next=${encodeURIComponent(nextPath)}&need=${capability}`);
  }
  return staff;
}
