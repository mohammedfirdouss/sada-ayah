import type { Metadata } from "next";
import Link from "next/link";
import { COPY } from "./_components/copy";

export const metadata: Metadata = { title: "Page not found · Sada Ayah" };

export default function NotFound() {
  return (
    <header className="hero">
      <span className="rub">Not found</span>
      <h1>This page is not here.</h1>
      <p>The link may be old, or the explanation may not be published yet.</p>
      <div className="actions">
        <Link className="btn" href="/quran">
          {COPY.actions.findVerse}
        </Link>
        <Link className="btn line" href="/">
          {COPY.nav.home}
        </Link>
      </div>
    </header>
  );
}
