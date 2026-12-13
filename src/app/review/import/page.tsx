import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/auth/session";
import { MAX_IMPORT_ITEMS } from "@/domain/youtube-import";
import { getDefaultStore } from "@/store";
import { ApproveAllForm } from "./ApproveAllForm";
import { importedToApprove } from "./approve-all";
import { ImportForm } from "./ImportForm";

export const metadata: Metadata = { title: "Import YouTube lectures · Sada Ayah" };

async function Gate() {
  const staff = await requireStaff("review", "/review/import");
  const batches = await importedToApprove(await getDefaultStore());
  const count = batches.reduce((n, b) => n + b.sections.length, 0);
  return (
    <>
      <p className="meta-row staff-meta">Signed in as {staff.name}.</p>
      <ImportForm />
      <ApproveAllForm count={count} />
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
