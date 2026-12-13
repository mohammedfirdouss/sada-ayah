import type { Metadata, Viewport } from "next";
import { Amiri, EB_Garamond, Inter } from "next/font/google";
import localFont from "next/font/local";
import Link from "next/link";
import { COPY } from "./_components/copy";
import { LanguageSwitcher } from "./_components/LanguageSwitcher";
import { SiteNav, TabBar } from "./_components/SiteNav";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"] });

const garamond = EB_Garamond({
  variable: "--font-garamond",
  subsets: ["latin", "latin-ext"],
  style: ["normal", "italic"],
});

const amiri = Amiri({
  variable: "--font-amiri",
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
});

const madani = localFont({
  src: "./fonts/UthmanicHafs1Ver18.woff2",
  variable: "--font-madani",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sada Ayah — Verse-by-Verse Tafsir",
  description:
    "Read Quran verses with Hausa, English, and Yoruba translations alongside approved tafsir lecture explanations.",
  icons: { icon: "/sada-ayah-mark.svg", apple: "/icons/apple-icon.png" },
  appleWebApp: { title: "Sada Ayah" },
};

export const viewport: Viewport = { themeColor: "#4a2e1b" };

function Mark() {
  return (
    <svg className="mark" viewBox="15 24 100 72" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
        <rect x="27" y="39" width="42" height="42" rx="4" />
        <rect x="27" y="39" width="42" height="42" rx="4" transform="rotate(45 48 60)" />
        <path d="M84 38 A32 32 0 0 1 84 82" />
        <path d="M98 27 A48 48 0 0 1 98 93" stroke="#C9A227" />
      </g>
      <text x="48" y="66" textAnchor="middle" fontWeight="700" fontSize="16" fill="currentColor" style={{ fontFamily: "var(--arabic)" }}>
        صدى
      </text>
    </svg>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${garamond.variable} ${amiri.variable} ${madani.variable}`}>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <header className="site-header">
          <div className="wrap bar">
            <Link href="/" className="brand" aria-label="Sada Ayah home">
              <Mark />
              <span>
                <b>Sada Ayah</b>
                <small>
                  <span lang="ar" dir="rtl">صدى آية</span> · Echo of a Verse
                </small>
              </span>
            </Link>
            <SiteNav />
            <div className="bar-end">
              <LanguageSwitcher />
              <Link href="/contribute" className="contribute-link">
                {COPY.nav.contribute}
              </Link>
            </div>
          </div>
          <div className="tooled" aria-hidden="true" />
          <span className="tongue" aria-hidden="true" />
        </header>
        <main id="main-content" className="page-main">
          {children}
        </main>
        <footer className="colophon">
          <div className="tooled" aria-hidden="true" />
          <div className="wrap grid">
            <div>
              <b>Colophon</b>
              <p>
                Sada Ayah · <span lang="ar" dir="rtl">صدى آية</span>. Local tafsir, kept and shared verse by verse.
              </p>
              <p>
                <Link href="/contribute">{COPY.nav.contribute}</Link> · {COPY.contribute.footer}
              </p>
            </div>
            <p>
              Quran text and translations from the{" "}
              <a href="https://quran.foundation">Quran Foundation</a> API. Only moderator-approved
              explanations are published.
            </p>
            <p>Built for the BuildGood Ramadan Buildathon. Sample lectures and scholars are fictional and marked “Sample”.</p>
          </div>
        </footer>
        <TabBar />
      </body>
    </html>
  );
}
