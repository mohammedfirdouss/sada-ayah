import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/auth/session";
import { MAX_IMPORT_ITEMS } from "@/domain/youtube-import";
import { ImportForm } from "./ImportForm";

export const metadata: Metadata = { title: "Import YouTube lectures · Sada Ayah" };

async function Gate() {
  const staff = await requireStaff("review", "/review/import");
  return (
    <>
      <p className="meta-row staff-meta">Signed in as {staff.name}.</p>
      <ImportForm />
    </>
  );
}

export default function ImportPage() {
  return (
    <>
      <header className="hero">
        <Link href="/review" className="meta-row">
          ← Review queue
        </Link>
        <h1>Import from YouTube</h1>
        <p>
          Add up to {MAX_IMPORT_ITEMS} lectures from a JSON file. Each gets one section for its verses with a
          fixed summary. Nothing is public until a moderator approves it.
        </p>
      </header>
      <Suspense fallback={<p className="loading-note">Loading…</p>}>
        <Gate />
      </Suspense>
    </>
  );
}
