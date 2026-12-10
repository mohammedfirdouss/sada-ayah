import type { Metadata } from "next";
import { Amiri, Geist } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const amiri = Amiri({
  variable: "--font-amiri",
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: "Sada Ayah — Verse-by-Verse Tafsir",
  description:
    "Read Quran verses with Hausa, English, and Yoruba translations alongside approved tafsir lecture explanations.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${amiri.variable}`}>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <header className="site-header">
          <div className="site-header-inner">
            <Link href="/" className="brand">
              Sada Ayah
            </Link>
            <span className="brand-tagline">Verse-by-verse tafsir</span>
          </div>
        </header>
        <main id="main-content" className="page-main">
          {children}
        </main>
        <footer className="site-footer">
          Quran text and translations from the Quran Foundation API. Only moderator-approved
          explanations are published.
        </footer>
      </body>
    </html>
  );
}
