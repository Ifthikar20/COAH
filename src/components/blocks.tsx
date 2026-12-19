import type { ReactNode } from "react";
import Link from "next/link";
import {
  BlurInText,
  Reveal,
  RollText,
  ScrubPanel,
  ScrubText,
  TitleReveal,
} from "@/components/motion";

/**
 * The shared layout patterns every page is composed from. Each one mirrors a
 * pattern measured on the reference site. Pages compose these and add words;
 * they do not restyle them. Styling lives in src/app/globals.css (section 9),
 * the motion in src/components/motion.
 *
 * The blocks bring their own gutters and keep their own distance from each
 * other (120px between sections, 80px below 1440px), so a page is a plain list
 * of them inside <PageShell width="full">.
 */

/**
 * The page-top title block: the title 200px from the top, as on the reference's
 * title pages. `size="hero"` is the home page's giant title.
 *
 * Directly above the sign-up panel the block is short, with the title at its
 * foot, so that the whole panel fits on the first screen. That happens by
 * itself when the panel is the next element; `compact` asks for it anywhere.
 */
export function PageTitle({
  title,
  note,
  size = "h1",
  compact,
}: {
  title: string;
  /** Small text at the right-hand end of the title row, e.g. a status. */
  note?: ReactNode;
  size?: "hero" | "h1";
  compact?: boolean;
}) {
  return (
    <header className="page-title" data-size={size} data-compact={compact ? "true" : undefined}>
      <TitleReveal as="h1" text={title} className="page-title-text" />
      {note ? <p className="page-title-note">{note}</p> : null}
    </header>
  );
}

/** A statement as the page's opening (About, Channels): large sentence, revealed line by line. */
export function HeroStatement({ text, as = "h1" }: { text: string; as?: "h1" | "p" }) {
  return (
    <header className="hero-statement">
      <TitleReveal as={as} text={text} mode="lines" className="hero-statement-text" />
    </header>
  );
}

/** Two or three short labelled columns under a statement. */
export function InfoRow({ items }: { items: { label: string; lines: ReactNode[] }[] }) {
  return (
    <Reveal as="section" className="info-row" data-columns={items.length}>
      {items.map((item) => (
        <div className="info-row-item" key={item.label}>
          <h2 className="info-row-label">{item.label}</h2>
          <ul className="info-row-lines">
            {item.lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
      ))}
    </Reveal>
  );
}

/**
 * Label on the left, content on the right: the reference's "Overview" pattern.
 * The children are stacked 40px apart in the content column. Below 810px the
 * label goes on top (the 40% frame, which is meant for two columns of items,
 * already does below 1200px).
 */
export function SplitSection({
  label,
  children,
  start = "30",
  id,
}: {
  label: string;
  children: ReactNode;
  /** Where the content column starts, as a percentage of the content width. */
  start?: "30" | "40" | "50";
  id?: string;
}) {
  return (
    <section className="split" data-start={start} id={id} aria-label={label}>
      <h2 className="split-label">{label}</h2>
      <div className="split-content">{children}</div>
    </section>
  );
}

/** The opening paragraph of a section, larger than body text. */
export function Lead({ children, size = "md" }: { children: ReactNode; size?: "lg" | "md" | "sm" }) {
  return (
    <p className="lead" data-size={size}>
      {children}
    </p>
  );
}

/** Body paragraphs at the reference's reading measure. */
export function Body({ children }: { children: ReactNode }) {
  return <div className="body-text">{children}</div>;
}

/**
 * The "(DETAILS)" pattern: a bracketed heading and label / value rows with
 * hairlines. Each row rises into place on its own as it scrolls into view.
 */
export function DetailRows({
  heading,
  rows,
}: {
  heading?: string;
  rows: { label: string; value: ReactNode }[];
}) {
  return (
    <div className="details">
      {heading ? <h3 className="details-heading">{heading}</h3> : null}
      <dl className="details-rows">
        {rows.map((row) => (
          <Reveal className="details-row" key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </Reveal>
        ))}
      </dl>
    </div>
  );
}

/** Bare rows of large text: a name, an optional small tag, an optional link. */
export function ListRows({
  items,
}: {
  items: { title: string; meta?: string; text?: string; href?: string; external?: boolean }[];
}) {
  return (
    <ul className="list-rows">
      {items.map((item) => (
        <li className="list-row" key={item.title}>
          {item.href ? (
            <a
              className="list-row-title"
              href={item.href}
              {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            >
              <BlurInText text={item.title} />
            </a>
          ) : (
            <BlurInText as="span" text={item.title} className="list-row-title" />
          )}
          {item.meta ? <span className="list-row-meta">{item.meta}</span> : null}
          {item.text ? <p className="list-row-text">{item.text}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * One big sentence that fills in as the reader scrolls. `size="md"` is the
 * smaller of the reference's two statement sizes, for a longer text.
 */
export function Statement({ text, size = "lg" }: { text: string; size?: "lg" | "md" }) {
  return (
    <section className="statement" data-size={size}>
      <ScrubText as="p" text={text} className="statement-text" />
    </section>
  );
}

/** Flat rounded panels side by side: a figure or keyword on top, a title and a line below. */
export function FlatPanels({
  items,
}: {
  items: { figure: string; title: string; text: string }[];
}) {
  return (
    <section className="flat-panels" data-count={items.length}>
      {items.map((item, index) => (
        <Reveal className="flat-panel" delay={index * 100} key={item.title}>
          <p className="flat-panel-figure">{item.figure}</p>
          <div className="flat-panel-body">
            <h3 className="flat-panel-title">{item.title}</h3>
            <p className="flat-panel-text">{item.text}</p>
          </div>
        </Reveal>
      ))}
    </section>
  );
}

/** A pill-shaped link that looks like the reference's buttons. */
export function PillLink({
  href,
  children,
  variant = "primary",
  external = false,
}: {
  href: string;
  children: string;
  variant?: "primary" | "secondary" | "on-dark";
  external?: boolean;
}) {
  const content = <RollText>{children}</RollText>;
  if (external) {
    return (
      <a className="pill" data-variant={variant} href={href} target="_blank" rel="noopener noreferrer">
        {content}
      </a>
    );
  }
  return (
    <Link className="pill" data-variant={variant} href={href}>
      {content}
    </Link>
  );
}

/** A plain text link with the rolling-text hover. */
export function TextLink({
  href,
  children,
  external = false,
}: {
  href: string;
  children: string;
  external?: boolean;
}) {
  const content = <RollText>{children}</RollText>;
  if (external) {
    return (
      <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">
        {content}
      </a>
    );
  }
  return (
    <Link className="text-link" href={href}>
      {content}
    </Link>
  );
}

/** A heading with a text link at the far end of the same row. On a phone the link goes under the heading. */
export function SectionTitleRow({
  title,
  link,
}: {
  title: string;
  link?: { href: string; label: string };
}) {
  return (
    <div className="section-title-row">
      <h2 className="section-title">{title}</h2>
      {link ? <TextLink href={link.href}>{link.label}</TextLink> : null}
    </div>
  );
}

/** Questions and answers as hairline rows that open in place. No JavaScript needed. */
export function Questions({ items }: { items: { question: string; answer: ReactNode }[] }) {
  return (
    <div className="questions">
      {items.map((item) => (
        <details className="question" key={item.question}>
          <summary className="question-summary">{item.question}</summary>
          <div className="question-answer">{item.answer}</div>
        </details>
      ))}
    </div>
  );
}

/** The 2px rule the reference puts between a statement and what follows it. */
export function Divider() {
  return <hr className="divider" />;
}

/** The closing call to action: a centred headline and a pill, in a panel that scales into place. */
export function ClosingCta({
  title,
  href,
  label,
}: {
  title: string;
  href: string;
  label: string;
}) {
  return (
    <section className="closing-cta">
      <ScrubPanel className="closing-cta-panel">
        <h2 className="closing-cta-title">{title}</h2>
        <PillLink href={href}>{label}</PillLink>
      </ScrubPanel>
    </section>
  );
}
