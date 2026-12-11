const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

/**
 * The site's public origin for absolute URLs in share metadata, read from the request because the
 * app runs behind Replit's proxy on hosts it does not know at build time.
 */
export function requestOrigin(headers: Pick<Headers, "get">): string {
  const first = (name: string) => headers.get(name)?.split(",")[0].trim() || null;
  const host = first("x-forwarded-host") ?? first("host");
  const proto = first("x-forwarded-proto") === "https" ? "https" : "http";
  return host && HOST.test(host) ? `${proto}://${host}` : "http://localhost";
}
