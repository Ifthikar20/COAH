import type { ReactNode } from "react";
import { TitleReveal } from "@/components/motion";
import { Fill, Notice } from "@/components/primitives";
import { isTodo } from "@/content/legal";
import styles from "./legal.module.css";

/**
 * Building blocks shared by the Privacy Policy and the Terms of Use. They only
 * produce plain semantic HTML (sections, headings, lists, tables), which the
 * shared .prose styles then set.
 */

export type LegalSectionInfo = { readonly id: string; readonly title: string };

/**
 * The frame of a legal document, after the spec's long-form blueprint: the
 * page title 200px from the top (it rises into place once, as on the
 * reference's title pages; nothing in the text animates), a muted "last
 * updated" line, then the text. From the tablet up the contents list among the
 * children sits in a column of its own on the left and stays in view; on a
 * phone it comes first, as a plain list.
 *
 * The shared .legal and .prose rules (globals.css) set the type; the additions
 * only these documents need are in legal.module.css.
 */
export function LegalPage({
  title,
  lastUpdated,
  children,
}: {
  title: string;
  /** ISO date, e.g. "2026-12-19". */
  lastUpdated: string;
  children: ReactNode;
}) {
  return (
    <article className={`legal ${styles.document}`}>
      <header className="legal-header">
        <TitleReveal as="h1" mode="block" text={title} />
        <p className="legal-updated">
          Last updated <time dateTime={lastUpdated}>{formatLegalDate(lastUpdated)}</time>
        </p>
      </header>
      <div className="prose">{children}</div>
    </article>
  );
}

/**
 * Shown while any detail the document relies on is still a placeholder, so
 * nobody mistakes a draft with gaps for the finished text.
 */
export function PendingDetailsNotice({ values }: { values: readonly string[] }) {
  if (!values.some(isTodo)) return null;
  return (
    <Notice tone="info">
      Some details on this page are still to be completed before launch. They are highlighted{" "}
      <mark className="todo">[like this]</mark>.
    </Notice>
  );
}

/** The numbered list of sections. Built from the same list as the headings, so the two cannot drift apart. */
export function Contents({ sections }: { sections: readonly LegalSectionInfo[] }) {
  return (
    <nav className={styles.contents} aria-labelledby="contents">
      <h2 id="contents">Contents</h2>
      <ol>
        {sections.map(({ id, title }) => (
          <li key={id}>
            <a href={`#${id}`}>{title}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * One numbered section. The number and the title come from the document's
 * section list, which is also what the table of contents is built from.
 */
export function LegalSection<const Sections extends readonly LegalSectionInfo[]>({
  sections,
  id,
  children,
}: {
  sections: Sections;
  id: Sections[number]["id"];
  children: ReactNode;
}) {
  const index = sections.findIndex((section) => section.id === id);
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id}>
        {index + 1}. {sections[index].title}
      </h2>
      {children}
    </section>
  );
}

/** A link to another site. It tells that site nothing about where the visitor came from. */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} rel="noopener noreferrer">
      {children}
    </a>
  );
}

/**
 * One of the operator's email addresses: a mail link once the owner has
 * filled it in, the highlighted placeholder until then.
 */
export function EmailAddress({ value }: { value: string }) {
  if (isTodo(value)) return <Fill value={value} />;
  return <a href={`mailto:${value}`}>{value}</a>;
}

export type DataTableRow = {
  key: string;
  /** One cell per column. The first one names the row. */
  cells: readonly ReactNode[];
};

/**
 * A table whose first column holds the row headers. On a narrow screen the
 * rows are restacked by CSS (legal.module.css); the explicit roles are what
 * keep it a table for assistive technology when that happens, because some
 * browsers drop table semantics as soon as `display` is changed.
 */
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: readonly string[];
  rows: readonly DataTableRow[];
}) {
  return (
    <table className={styles.table} role="table">
      <caption>{caption}</caption>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map((column) => (
            <th key={column} scope="col" role="columnheader">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map(({ key, cells }) => (
          <tr key={key} role="row">
            {cells.map((cell, index) =>
              index === 0 ? (
                <th key={columns[index]} scope="row" role="rowheader">
                  {cell}
                </th>
              ) : (
                <td key={columns[index]} role="cell" data-label={columns[index]}>
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "December 19, 2026" from "2026-12-19": the form LegalPage uses for the date under the title. */
export function formatLegalDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );
}

/** "X", "X and YouTube", "X, YouTube and TikTok". */
export function listInWords(items: readonly string[]): string {
  return new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" }).format(items);
}
