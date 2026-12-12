import { latestToday as latestTodayAt } from "@/domain/lecture-commands";

export function latestToday(): string {
  return latestTodayAt(new Date().toISOString());
}
