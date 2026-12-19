import type { ReactNode } from "react";
import { Reveal } from "@/components/motion";
import { isTodo, operator } from "@/content/legal";
import { channelStatus } from "@/content/pages";
import type { SocialChannel } from "@/content/site";

/**
 * Small patterns the content pages need on top of src/components/blocks.tsx.
 * Each mirrors a measured pattern of the reference site (see the comments).
 * Styling lives in src/app/styles/pages.css under the matching `cp-` classes.
 */

/** An operator detail from src/content/legal.ts, or null while the owner has not filled it in. */
export function filled(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" || isTodo(trimmed) ? null : trimmed;
}

/** The operator details that are filled in. Nothing here is ever a placeholder. */
export function operatorDetails() {
  return {
    legalName: filled(operator.legalName),
    postalAddress: filled(operator.postalAddress),
    location: filled(operator.location),
    contactEmail: filled(operator.contactEmail),
    privacyEmail: filled(operator.privacyEmail),
  };
}

/** An email address as a mailto link. A long address wraps instead of widening the page. */
export function MailLink({ address }: { address: string }) {
  return (
    <a className="cp-link cp-mail" href={`mailto:${address}`}>
      {address}
    </a>
  );
}

/** The small mono "SOON" (or "LIVE") marker next to a channel. */
export function StatusTag({ live }: { live: boolean }) {
  return (
    <span className="tag" data-state={live ? "live" : "soon"}>
      {live ? channelStatus.live : channelStatus.soon}
    </span>
  );
}

/**
 * One channel as a line of text: a link (with its handle) when it is live, the
 * name and a "Soon" marker when it is not. A channel without a URL is never a link.
 */
export function ChannelLine({ channel }: { channel: SocialChannel }) {
  if (channel.url) {
    return (
      // Opens in a new tab so the page being read is not lost.
      <a className="cp-link" href={channel.url} target="_blank" rel="noopener noreferrer">
        {channel.label}
        {channel.handle ? <span className="cp-handle"> {channel.handle}</span> : null}
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <span className="cp-pending">
      {channel.label} <StatusTag live={false} />
    </span>
  );
}

/** The 2px divider the reference puts between a statement and the row beneath it. */
export function Divider() {
  return (
    <div className="cp-divider">
      <hr />
    </div>
  );
}

/**
 * The caption row: one short line on the left, a paragraph and a button in a
 * column that starts halfway across (the reference's row under its About photo).
 */
export function CaptionRow({ line, children }: { line: string; children: ReactNode }) {
  return (
    <div className="cp-caption">
      <p className="cp-caption-line">{line}</p>
      <Reveal className="cp-caption-body">{children}</Reveal>
    </div>
  );
}

export type Item = {
  title: string;
  /** A paragraph under the title (the reference's "values" items). */
  text?: string;
  /** A short muted line under the title (the reference's name-and-date entries). */
  note?: string;
  /** A link or other small follow-up under the text. */
  action?: ReactNode;
};

/**
 * Titled items in one or two columns: the grid on the right of the reference's
 * About lists. Each item fades and rises on its own as it scrolls into view.
 */
export function ItemGrid({ items, columns = 2 }: { items: readonly Item[]; columns?: 1 | 2 }) {
  return (
    <ul className="cp-items" data-columns={columns}>
      {items.map((item) => (
        <Reveal as="li" className="cp-item" key={item.title}>
          <h3 className="cp-item-title">{item.title}</h3>
          {item.note ? <p className="cp-item-note">{item.note}</p> : null}
          {item.text ? <p className="cp-item-text">{item.text}</p> : null}
          {item.action ? <p className="cp-item-action">{item.action}</p> : null}
        </Reveal>
      ))}
    </ul>
  );
}

/**
 * A flat rounded panel holding one sentence, set large and centred. It stands
 * where the reference has its second photograph.
 */
export function PrinciplePanel({ label, text }: { label: string; text: string }) {
  return (
    <section className="cp-principle" aria-labelledby="principle-label">
      <Reveal className="cp-principle-panel">
        <h2 className="cp-principle-label t-mono muted" id="principle-label">
          {label}
        </h2>
        <p className="cp-principle-text">{text}</p>
      </Reveal>
    </section>
  );
}

/** A row of plain text links at the end of a section (the reference's title row with a link). */
export function LinkRow({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="cp-link-row" aria-labelledby="link-row-title">
      <div className="cp-link-row-head">
        <h2 className="cp-link-row-title" id="link-row-title">
          {title}
        </h2>
        {text ? <p className="cp-link-row-text">{text}</p> : null}
      </div>
      <div className="cp-link-row-links">{children}</div>
    </section>
  );
}
