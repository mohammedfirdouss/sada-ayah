import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/auth/session";
import { latestToday } from "../dates";
import { YouTubeForm } from "./YouTubeForm";

export const metadata: Metadata = { title: "Add a YouTube lecture · Sada Ayah" };

async function Panel() {
  const staff = await requireStaff("upload", "/upload/youtube");
  return (
    <>
      <p className="meta-row">
        Signed in as {staff.name}. <Link href="/upload">Upload an audio file instead</Link>
      </p>
      <YouTubeForm today={latestToday()} />
    </>
  );
}

export default function YouTubeUploadPage() {
  return (
    <>
      <header className="hero">
        <h1>Add a YouTube lecture</h1>
        <p>
          Link a tafsir lecture the scholar already shares on YouTube. The video stays on YouTube and its
          views stay with the scholar. Nothing is public until a moderator approves each verse section.
        </p>
      </header>
      <Suspense fallback={<p className="loading-note">Loading…</p>}>
        <Panel />
      </Suspense>
    </>
  );
}
