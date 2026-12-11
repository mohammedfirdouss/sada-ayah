import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/auth/session";
import { can } from "@/auth/staff";
import { latestToday } from "./dates";
import { UploadForm } from "./UploadForm";

export const metadata: Metadata = { title: "Upload a lecture · Sada Ayah" };

async function UploadPanel({ searchParams }: PageProps<"/upload">) {
  const staff = await requireStaff("upload", "/upload");
  const params = await searchParams;
  const uploaded = params.uploaded === "1";
  return (
    <>
      <p className="meta-row">
        Signed in as {staff.name}.{" "}
        {can(staff, "review") && <Link href="/review">Review queue</Link>}
      </p>
      <p className="meta-row">
        The lecture is already on YouTube? <Link href="/upload/youtube">Add it by link</Link>
      </p>
      {uploaded && (
        <p className="notice" role="status">
          Thank you. The lecture is uploaded and a moderator will review it before anything is public.
          {params.transcript === "failed" && " The transcript could not be read, so a moderator will place the verses by hand."}
        </p>
      )}
      <UploadForm today={latestToday()} />
    </>
  );
}

export default function UploadPage(props: PageProps<"/upload">) {
  return (
    <>
      <header className="hero">
        <h1>Upload a lecture</h1>
        <p>
          Add a recorded tafsir lecture. Nothing is public until a moderator approves each verse section.
        </p>
      </header>
      <Suspense fallback={<p className="loading-note">Loading…</p>}>
        <UploadPanel {...props} />
      </Suspense>
    </>
  );
}
