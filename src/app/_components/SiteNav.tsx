"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const LINKS = [
  { href: "/", label: "Home", match: (p: string) => p === "/" },
  {
    href: "/quran",
    label: "Verses",
    match: (p: string) => p === "/quran" || p.startsWith("/surah/") || p.startsWith("/verse/"),
  },
  { href: "/#lectures", label: "Lectures", match: (p: string) => p.startsWith("/lecture/") },
  { href: "/ask", label: "Ask", match: (p: string) => p.startsWith("/ask") },
  { href: "/review", label: "Moderators", match: (p: string) => p.startsWith("/review") },
  { href: "/topics", label: "Topics", match: (p: string) => p.startsWith("/topics") },
  { href: "/upload", label: "Upload", match: (p: string) => p.startsWith("/upload"), cta: true },
] as const;

/** The layout survives client navigation, so the mobile menu would otherwise stay open on the next page. */
function closeMenu(event: React.MouseEvent<HTMLAnchorElement>) {
  event.currentTarget.closest("details")?.removeAttribute("open");
}

function Links({ pathname }: { readonly pathname: string | null }) {
  return LINKS.map((link) => (
    <Link
      key={link.label}
      href={link.href}
      className={"cta" in link ? "cta" : undefined}
      aria-current={pathname !== null && link.match(pathname) ? "page" : undefined}
      onClick={closeMenu}
    >
      {link.label}
    </Link>
  ));
}

function CurrentLinks() {
  return <Links pathname={usePathname()} />;
}

/** The pathname is request-time data, so prerendered shells show the links without a current page. */
function NavLinks() {
  return (
    <Suspense fallback={<Links pathname={null} />}>
      <CurrentLinks />
    </Suspense>
  );
}

export function SiteNav() {
  return (
    <>
      <nav className="nav" aria-label="Main">
        <NavLinks />
      </nav>
      <details className="menu">
        <summary>Menu</summary>
        <nav className="menu-list" aria-label="Main">
          <NavLinks />
        </nav>
      </details>
    </>
  );
}
