import { pathToFileURL } from "node:url";
import { buildSampleLectures } from "../src/samples/lectures";
import { getDefaultStore, type LectureStore } from "../src/store";

export type SeedReport = {
  readonly inserted: readonly string[];
  readonly skipped: readonly string[];
};

export async function seedSampleLectures(store: LectureStore): Promise<SeedReport> {
  const lectures = buildSampleLectures();
  const inserted: string[] = [];
  const skipped: string[] = [];

  for (const lecture of lectures) {
    if ((await store.insertLecture(lecture)) === "inserted") {
      inserted.push(lecture.id);
    } else {
      skipped.push(lecture.id);
    }
  }

  return { inserted, skipped };
}

async function main() {
  const store = await getDefaultStore();
  try {
    const report = await seedSampleLectures(store);
    console.log(
      `Seed complete: inserted ${report.inserted.length} (${report.inserted.join(", ") || "none"}), skipped ${report.skipped.length} (${report.skipped.join(", ") || "none"}).`
    );
  } finally {
    await store.close();
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
