// A date is "not in the future" if it has started somewhere on Earth (UTC+14), so a volunteer
// in Nigeria can upload a lecture recorded tonight whatever the server's timezone.
export function latestToday(): string {
  return new Date(Date.now() + 14 * 3600 * 1000).toISOString().slice(0, 10);
}
