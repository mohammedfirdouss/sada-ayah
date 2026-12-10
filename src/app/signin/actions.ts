"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffConfig } from "@/auth/session";
import { safeNextPath, SESSION_COOKIE, SESSION_TTL_SEC, signSession } from "@/auth/staff";

export type SignInState = { readonly kind: "idle" } | { readonly kind: "error"; readonly message: string };

const FAILED_SIGN_IN_DELAY_MS = 400;

export async function signIn(_prev: SignInState, form: FormData): Promise<SignInState> {
  const config = staffConfig();
  if (config.kind !== "ok") return { kind: "error", message: "Staff sign-in is not configured." };

  const passcode = form.get("passcode");
  const staff = typeof passcode === "string" ? config.directory.byPasscode(passcode) : null;
  if (!staff) {
    await new Promise((resolve) => setTimeout(resolve, FAILED_SIGN_IN_DELAY_MS));
    return { kind: "error", message: "That passcode is not recognised. Check it and try again." };
  }

  (await cookies()).set(SESSION_COOKIE, signSession(staff.name, config.secret, Math.floor(Date.now() / 1000)), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });
  redirect(safeNextPath(form.get("next")));
}

export async function signOut(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/signin");
}
