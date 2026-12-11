import type { ReactNode } from "react";

type DisclosureProps = {
  /** Plain name of what is inside: "Word by word", "Topics". */
  readonly title: ReactNode;
  /** Makes the title a heading, so screen readers can jump to it like the page's other sections. */
  readonly level?: 2 | 3;
  /** One fact that helps a reader decide to open it: "3 topics", "Ibn Kathir, abridged". */
  readonly meta?: ReactNode;
  /** Lets a link such as /verse/2/183#topics point at the section. */
  readonly id?: string;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
};

/**
 * A folded extra on a page, in the manuscript style. A native <details>, so it opens on any phone
 * without JavaScript and keeps its content in the server-rendered page. Render nothing rather than an
 * empty Disclosure when there is nothing to show.
 */
export function Disclosure({ title, level, meta, id, defaultOpen = false, children }: DisclosureProps) {
  const Title = level ? (`h${level}` as const) : "span";
  return (
    <details className="disclosure" id={id} open={defaultOpen}>
      <summary>
        <Title className="disclosure-title">{title}</Title>
        {meta && <span className="disclosure-meta">{meta}</span>}
        <span className="disclosure-chevron" aria-hidden="true" />
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}
