import type { Metadata } from "next";
import Link from "next/link";
import {
  Body,
  DetailRows,
  FlatPanels,
  Lead,
  PageTitle,
  Questions,
  SectionTitleRow,
  SplitSection,
  TextLink,
} from "@/components/blocks";
import { PageShell } from "@/components/primitives";
import { SignupPanel } from "@/components/SignupPanel";
import { LinkRow, operatorDetails } from "@/components/site/parts";
import { operator as operatorFacts } from "@/content/legal";
import { PAGE_ROUTES, newsletter } from "@/content/pages";
import { ROUTES } from "@/lib/waitlist/contract";

export const metadata: Metadata = {
  title: newsletter.meta.title,
  description: newsletter.meta.description,
  alternates: { canonical: PAGE_ROUTES.newsletter },
};

const questionLinkTargets = {
  preferences: ROUTES.preferences,
  privacy: ROUTES.privacy,
  terms: ROUTES.terms,
} as const;

export default function NewsletterPage() {
  const { details } = newsletter;
  // The legal name once the owner has filled it in; the brand name until then.
  const sender = operatorDetails().legalName ?? operatorFacts.brandName;

  return (
    <PageShell width="full">
      <PageTitle title={newsletter.title} note={newsletter.titleNote} />

      {/* The same panel as on the home page. The newsletter box is never ticked in advance. */}
      <SignupPanel source="newsletter" />

      <SplitSection label={newsletter.overview.label} start="30">
        <Lead>{newsletter.overview.lead}</Lead>
        <Body>
          {newsletter.overview.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Body>
        <DetailRows
          heading={details.heading}
          rows={[
            { label: details.contents.label, value: details.contents.value },
            { label: details.status.label, value: details.status.value },
            { label: details.frequency.label, value: details.frequency.value },
            { label: details.cost.label, value: details.cost.value },
            {
              label: details.leaving.label,
              value: (
                <>
                  {details.leaving.value}{" "}
                  <Link href={ROUTES.preferences}>{details.leaving.link}</Link>
                </>
              ),
            },
            { label: details.sender.label, value: sender },
          ]}
        />
      </SplitSection>

      <section className="cp-next" aria-label={newsletter.next.title}>
        <SectionTitleRow title={newsletter.next.title} />
        <FlatPanels items={[...newsletter.next.steps]} />
      </section>

      <SplitSection label={newsletter.questions.title} start="30">
        <Questions
          items={newsletter.questions.items.map((item) => ({
            question: item.question,
            answer: (
              <>
                <p>{item.answer}</p>
                {item.link ? (
                  <p>
                    <TextLink href={questionLinkTargets[item.link]}>
                      {newsletter.questions.links[item.link]}
                    </TextLink>
                  </p>
                ) : null}
              </>
            ),
          }))}
        />
      </SplitSection>

      <LinkRow title={newsletter.smallPrint.title} text={newsletter.smallPrint.text}>
        <TextLink href={ROUTES.privacy}>{newsletter.smallPrint.privacy}</TextLink>
        <TextLink href={ROUTES.terms}>{newsletter.smallPrint.terms}</TextLink>
      </LinkRow>
    </PageShell>
  );
}
