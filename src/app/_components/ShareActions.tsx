"use client";

import { useState, useSyncExternalStore } from "react";
import { whatsAppHref, type ShareMessage } from "./share";

const noSubscribe = () => () => {};
const clientOrigin = () => window.location.origin;
/** The share sheet is for phones; desktop browsers that expose it give a worse experience than the links. */
const clientCanShare = () =>
  typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;

type ShareActionsProps = {
  readonly path: string;
  readonly message: ShareMessage;
  /** Names the clip for screen readers when several glosses share one page. */
  readonly label: string;
};

export function ShareActions({ path, message, label }: ShareActionsProps) {
  const origin = useSyncExternalStore(noSubscribe, clientOrigin, () => "");
  const canShare = useSyncExternalStore(noSubscribe, clientCanShare, () => false);
  const [status, setStatus] = useState("");
  const url = `${origin}${path}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Link copied");
    } catch {
      setStatus(`Copy this link: ${url}`);
    }
  }

  async function share() {
    try {
      await navigator.share({ text: message.text, url });
    } catch {
      // Closing the share sheet rejects too; the buttons stay for another try.
    }
  }

  return (
    <div className="share" role="group" aria-label={`Share ${label}`}>
      <a className="btn line share-wa" href={origin ? whatsAppHref(message, url) : undefined} target="_blank" rel="noopener noreferrer">
        Share on WhatsApp
      </a>
      <button type="button" className="btn line" onClick={copy}>
        Copy link
      </button>
      {canShare && (
        <button type="button" className="btn line" onClick={share}>
          Share…
        </button>
      )}
      <span className="share-status" role="status">
        {status}
      </span>
    </div>
  );
}
