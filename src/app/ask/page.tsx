import type { Metadata } from "next";
import { AskForm } from "./AskForm";

export const metadata: Metadata = {
  title: "Ask Sada Ayah",
  description: "Ask in Hausa, Yoruba or English and hear what local scholars said, from moderator-approved explanations only.",
};

export default function AskPage() {
  return (
    <div className="wide ask-page">
      <section className="sec" aria-labelledby="ask-heading">
        <div className="sec-head">
          <span className="rub">Ask Sada Ayah</span>
          <h1 id="ask-heading">What did our scholars say?</h1>
        </div>
        <p className="lead">
          Ask about a topic or a verse. The answer is drawn only from explanations a moderator has approved, and each
          one links to the scholar&apos;s recording at that minute.
        </p>
        <AskForm id="ask-page" />
      </section>
    </div>
  );
}
