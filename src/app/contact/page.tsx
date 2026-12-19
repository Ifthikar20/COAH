import type { Metadata } from "next";
import { ClosingCta, PageTitle } from "@/components/blocks";
import { PageShell } from "@/components/primitives";
import { ContactBlock } from "@/components/site/ContactBlock";
import { JOIN_HREF, PAGE_ROUTES, contact } from "@/content/pages";

export const metadata: Metadata = {
  title: contact.meta.title,
  description: contact.meta.description,
  alternates: { canonical: PAGE_ROUTES.contact },
};

export default function ContactPage() {
  return (
    <PageShell width="full">
      <PageTitle title={contact.title} />
      <ContactBlock />
      <ClosingCta title={contact.closing.title} href={JOIN_HREF} label={contact.closing.action} />
    </PageShell>
  );
}
