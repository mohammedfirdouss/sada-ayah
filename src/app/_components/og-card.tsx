import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { PublishedSection } from "@/domain/types";
import { previewLine } from "./share";

const asset = (name: string) => readFile(join(process.cwd(), "assets/og", name));
const [garamond, inter, mark] = await Promise.all([
  asset("EBGaramond-Regular.ttf"),
  asset("Inter-SemiBold.ttf"),
  asset("mark.png"),
]);
const markSrc = `data:image/png;base64,${mark.toString("base64")}`;

export type OgCard = {
  readonly verseLabel: string;
  readonly section: PublishedSection | null;
};

const C = {
  paper: "#f6f1e7",
  leaf: "#fbf8f1",
  edge: "#e6dac2",
  ink: "#1f1a15",
  muted: "#5f5950",
  rubric: "#a3301f",
  green: "#0f3d2e",
  gold: "#c9a227",
};

function Dot({ color }: { color: string }) {
  return <div style={{ width: 12, height: 12, borderRadius: 6, background: color }} />;
}

/**
 * The shared-link card. Arabic is left out: Satori's shaping crashes on Amiri and Noto Naskh
 * Arabic ("lookupType: 5 - substFormat: 3 is not yet supported"), so Quran text never reaches it.
 */
export function ogCard({ verseLabel, section }: OgCard): ImageResponse {
  const line = section ? previewLine(section, 140) : "";

  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: C.paper, padding: 36 }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            background: C.leaf,
            border: `2px solid ${C.edge}`,
            boxShadow: `8px 8px 0 0 ${C.edge}`,
            padding: "48px 64px 40px",
            fontFamily: "Garamond",
            color: C.ink,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ display: "flex", gap: 6 }}>
              <Dot color={C.rubric} />
              <Dot color={C.gold} />
              <Dot color={C.green} />
            </div>
            <div style={{ fontFamily: "Inter", fontSize: 22, letterSpacing: 4, color: C.rubric }}>
              {section ? "VERSE EXPLAINED BY A LOCAL SCHOLAR" : "VERSE BY VERSE TAFSIR"}
            </div>
            {section?.sample && (
              <div
                style={{
                  fontFamily: "Inter",
                  fontSize: 18,
                  letterSpacing: 3,
                  color: C.rubric,
                  border: `2px solid ${C.rubric}`,
                  padding: "4px 10px",
                  marginLeft: "auto",
                }}
              >
                SAMPLE
              </div>
            )}
          </div>

          <div style={{ fontSize: 88, lineHeight: 1, marginTop: 22, color: C.green }}>{verseLabel}</div>

          {line ? (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 20, gap: 12 }}>
              <div style={{ fontSize: 38, lineHeight: 1.3 }}>{`“${line}”`}</div>
              <div style={{ fontFamily: "Inter", fontSize: 22, color: C.muted }}>{section?.speaker}</div>
            </div>
          ) : (
            <div style={{ fontSize: 40, lineHeight: 1.3, marginTop: 24, color: C.muted }}>
              Hausa, Yoruba and English explanations from local scholars, approved by a moderator.
            </div>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 18,
              marginTop: "auto",
              paddingTop: 20,
              borderTop: `2px solid ${C.edge}`,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img only */}
            <img src={markSrc} width={100} height={72} alt="" />
            <div style={{ fontSize: 40 }}>Sada Ayah</div>
            <div style={{ fontFamily: "Inter", fontSize: 20, color: C.muted, marginLeft: "auto" }}>
              Local tafsir, verse by verse
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Garamond", data: garamond, weight: 400, style: "normal" },
        { name: "Inter", data: inter, weight: 600, style: "normal" },
      ],
    }
  );
}
