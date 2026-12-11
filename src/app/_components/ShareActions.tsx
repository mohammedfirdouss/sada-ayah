"use client";

import { useState, useSyncExternalStore } from "react";
import { whatsAppHref, type ShareMessage } from "./share";
import { useCloseWhenLeft } from "./useCloseWhenLeft";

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

/**
 * One "Share" button per explanation that opens a small menu, WhatsApp first. Three buttons on every
 * explanation would be nine on a verse that three scholars explained.
 */
export function ShareActions({ path, message, label }: ShareActionsProps) {
  const ref = useCloseWhenLeft();
  const origin = useSyncExternalStore(noSubscribe, clientOrigin, () => "");
  const canShare = useSyncExternalStore(noSubscribe, clientCanShare, () => false);
  const [status, setStatus] = useState("");
  const url = `${origin}${path}`;

  const close = () => {
    if (ref.current) ref.current.open = false;
  };

  async function copy() {
    close();
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Link copied");
    } catch {
      setStatus(`Copy this link: ${url}`);
    }
  }

  async function share() {
    close();
    try {
      await navigator.share({ text: message.text, url });
    } catch {
      // Closing the share sheet rejects too; the buttons stay for another try.
    }
  }

  return (
    <div className="share">
      <details className="share-menu" ref={ref}>
        <summary aria-label={`Share ${label}`}>Share</summary>
        <div className="share-list">
          <a
            className="share-wa"
            href={origin ? whatsAppHref(message, url) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            onClick={close}
          >
            WhatsApp
          </a>
          <button type="button" onClick={copy}>
            Copy link
          </button>
          {canShare && (
            <button type="button" onClick={share}>
              Other apps
            </button>
          )}
        </div>
      </details>
      <span className="share-status" role="status">
        {status}
      </span>
    </div>
  );
}
