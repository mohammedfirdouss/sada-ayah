import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { currentStaff, staffConfig } from "@/auth/session";
import { safeNextPath } from "@/auth/staff";
import { signOut } from "./actions";
import { SignInForm } from "./SignInForm";

export const metadata: Metadata = { title: "Staff sign in · Sada Ayah" };

const NEED_LABELS: Record<string, string> = {
  upload: "upload lectures",
  review: "review lectures",
};

async function SignInPanel({ searchParams }: PageProps<"/signin">) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const need = typeof params.need === "string" ? NEED_LABELS[params.need] : undefined;
  const config = staffConfig();
  if (config.kind !== "ok") {
    return (
      <p className="empty-state" role="status">
        Staff sign-in is not configured on this server. {config.reason}
      </p>
    );
  }
  const staff = await currentStaff();

  return (
    <>
      {staff && (
        <div className="card">
          <p>
            Signed in as <strong>{staff.name}</strong>.
            {need && !staff.can.includes(params.need as "upload" | "review") && (
              <> This passcode cannot {need}. Sign in with another passcode below.</>
            )}
          </p>
          <div className="button-row">
            {staff.can.includes("upload") && (
              <Link href="/upload" className="button button-secondary">
                Upload a lecture
              </Link>
            )}
            {staff.can.includes("review") && (
              <Link href="/review" className="button button-secondary">
                Review queue
              </Link>
            )}
            <form action={signOut}>
              <button type="submit" className="button button-secondary">
                Sign out
              </button>
            </form>
          </div>
        </div>
      )}
      <SignInForm next={next} />
    </>
  );
}

export default function SignInPage(props: PageProps<"/signin">) {
  return (
    <>
      <header className="hero">
        <span className="rub">Staff</span>
        <h1>Staff sign in</h1>
        <p>Media volunteers and moderators sign in with the passcode they were given.</p>
      </header>
      <Suspense fallback={<p className="loading-note">Loading…</p>}>
        <SignInPanel {...props} />
      </Suspense>
    </>
  );
}
