// Run: npm run qul-fixture -- "<path>/matching-ayah.json"
// The QUL Similar Ayah file (qul.tarteel.ai) is not committed, so CI cannot read it. We
// commit only the derived verse-key pairs (no Quran text) plus the source's sha256.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { VerseKey } from "../src/domain/types";
import { keyToOrdinal, parseVerseKey } from "../src/domain/verses";

type QulMatch = { readonly matched_ayah_key: string; readonly coverage: number };

export type QulFixture = {
  readonly source: string;
  readonly sha256: string;
  /** Unordered pairs, each [a, b] with a before b, list sorted by ordinal. */
  readonly pairs: ReadonlyArray<readonly [VerseKey, VerseKey]>;
};

function parseKey(raw: string): VerseKey {
  const key = parseVerseKey(raw);
  if (key === null) throw new Error(`Unknown verse key in QUL data: ${raw}`);
  return key;
}

/** Pairs QUL reports with coverage 100 in both directions. */
export function fullMatchPairs(
  raw: Readonly<Record<string, readonly QulMatch[]>>
): Array<[VerseKey, VerseKey]> {
  const byId = new Map<string, [VerseKey, VerseKey]>();
  for (const [rawA, matches] of Object.entries(raw)) {
    const a = parseKey(rawA);
    for (const m of matches) {
      const b = parseKey(m.matched_ayah_key);
      if (m.coverage !== 100) continue;
      const back = raw[m.matched_ayah_key]?.find((x) => x.matched_ayah_key === rawA);
      if (back?.coverage !== 100) continue;
      const pair: [VerseKey, VerseKey] = keyToOrdinal(a) < keyToOrdinal(b) ? [a, b] : [b, a];
      byId.set(pair.join("|"), pair);
    }
  }
  return [...byId.values()].sort(
    ([a1, b1], [a2, b2]) => keyToOrdinal(a1) - keyToOrdinal(a2) || keyToOrdinal(b1) - keyToOrdinal(b2)
  );
}

function main(): void {
  const input = process.argv[2];
  if (!input) throw new Error("usage: npm run qul-fixture -- <matching-ayah.json>");
  const bytes = readFileSync(input);
  const pairs = fullMatchPairs(JSON.parse(bytes.toString("utf8")));
  const fixture: QulFixture = {
    source: "QUL Similar Ayah (qul.tarteel.ai): matching-ayah.json",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    pairs,
  };
  const lines = pairs.map((p) => `    ${JSON.stringify(p)}`);
  const json =
    `{\n  "source": ${JSON.stringify(fixture.source)},\n  "sha256": "${fixture.sha256}",\n` +
    `  "pairs": [\n${lines.join(",\n")}\n  ]\n}\n`;
  const outPath = path.resolve(process.cwd(), "data/qul-full-match-pairs.json");
  writeFileSync(outPath, json, "utf8");
  console.log(`Wrote ${pairs.length} pairs to ${outPath}`);
}

main();
