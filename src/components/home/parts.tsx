import type { ReactNode } from "react";
import Link from "next/link";
import { SectionTitleRow } from "@/components/blocks";
import { Reveal } from "@/components/motion";
import type { RichLine } from "@/content/home";

/**
 * Pieces only the home page uses. Everything else on the page comes from
 * src/components/blocks.tsx. Styling lives in src/app/styles/home.css.
 */

const LINK = /\[([^\]]+)\]\((\/[^)\s]*)\)/g;

/** A line of copy from src/content/home.ts with its [label](/path) links made real. */
export function RichText({ text }: { text: RichLine }): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const [whole, label, href] = match;
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(
      <Link href={href} key={match.index}>
        {label}
      </Link>,
    );
    last = match.index + whole.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/**
 * A titled section in the reference's "what we do" shape: a title row, then one
 * short sentence on the left and the content in the right-hand half.
 */
export function TitledSplit({
  id,
  title,
  link,
  intro,
  children,
}: {
  /** Prefix for the heading's id, so the section can be named by it. */
  id: string;
  title: string;
  link?: { href: string; label: string };
  intro: string;
  children: ReactNode;
}) {
  return (
    <section className="home-titled" aria-label={title} data-section={id}>
      <SectionTitleRow title={title} link={link} />
      <div className="home-titled-row">
        <Reveal as="p" className="home-titled-intro">
          {intro}
        </Reveal>
        <div className="home-titled-content">{children}</div>
      </div>
    </section>
  );
}
