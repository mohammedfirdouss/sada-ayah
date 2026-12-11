"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { COPY } from "./copy";

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ICONS = {
  home: <path {...stroke} d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9M10 19v-5h4v5" />,
  quran: (
    <path {...stroke} d="M12 7c-2-1.6-4.6-2-8-2v13c3.4 0 6 .4 8 2 2-1.6 4.6-2 8-2V5c-3.4 0-6 .4-8 2zm0 0v13" />
  ),
  topics: (
    <path {...stroke} d="M4 12.6V5h7.6l8 8-7.6 7.6-8-8zM8.2 8.6h.01" />
  ),
  ask: (
    <path
      {...stroke}
      d="M5 5.5h14v10H11l-4 3.5v-3.5H5zM10 9a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.4M12 13.6h.01"
    />
  ),
} satisfies Record<string, ReactNode>;

type NavItem = {
  readonly href: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly match: (pathname: string) => boolean;
};

/** The listener's places, at most four. A new feature goes inside one of these. Staff pages stay out. */
const NAV: readonly NavItem[] = [
  { href: "/", label: COPY.nav.home, icon: ICONS.home, match: (p) => p === "/" },
  {
    href: "/quran",
    label: COPY.nav.quran,
    icon: ICONS.quran,
    match: (p) => p === "/quran" || p.startsWith("/surah/") || p.startsWith("/verse/"),
  },
  { href: "/topics", label: COPY.nav.topics, icon: ICONS.topics, match: (p) => p.startsWith("/topics") },
  { href: "/ask", label: COPY.nav.ask, icon: ICONS.ask, match: (p) => p.startsWith("/ask") },
];

function Items({ pathname, icons }: { readonly pathname: string | null; readonly icons: boolean }) {
  return NAV.map((item) => (
    <Link key={item.href} href={item.href} aria-current={pathname !== null && item.match(pathname) ? "page" : undefined}>
      {icons && (
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          {item.icon}
        </svg>
      )}
      <span>{item.label}</span>
    </Link>
  ));
}

function CurrentItems({ icons }: { readonly icons: boolean }) {
  return <Items pathname={usePathname()} icons={icons} />;
}

/** The pathname is request-time data, so prerendered shells show the links without a current page. */
function NavItems({ icons }: { readonly icons: boolean }) {
  return (
    <Suspense fallback={<Items pathname={null} icons={icons} />}>
      <CurrentItems icons={icons} />
    </Suspense>
  );
}

/** Text links in the header from 900px up. */
export function SiteNav() {
  return (
    <nav className="nav" aria-label="Main">
      <NavItems icons={false} />
    </nav>
  );
}

/** The same places as a bottom tab bar below 900px: always visible, one tap, no menu to discover. */
export function TabBar() {
  return (
    <nav className="tabbar" aria-label="Main">
      <NavItems icons />
    </nav>
  );
}
