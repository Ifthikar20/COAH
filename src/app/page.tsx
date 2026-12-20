import type { Metadata } from "next";
import {
  Body,
  Lead,
  ListRows,
  PageTitle,
  Questions,
  SplitSection,
  Statement,
} from "@/components/blocks";
import { RichText, TitledSplit } from "@/components/home/parts";
import { PageShell } from "@/components/primitives";
import { SignupPanel } from "@/components/SignupPanel";
import { home } from "@/content/home";
import { socials } from "@/content/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/**
 * The home page: the reference's project page, top to bottom, with the sign-up
 * panel where its big photographs are and type where the rest of them were.
 */
export default function Home() {
  return (
    <PageShell width="full">
      <div className="home">
        <PageTitle title={home.title} note={home.note} size="hero" />

        <SignupPanel source="home" />

        <SplitSection label={home.overview.label} start="30">
          <Lead>{home.overview.lead}</Lead>
          <Body>
            {home.overview.body.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </Body>
        </SplitSection>

        <Statement text={home.statement} />

        <SplitSection label={home.questions.title} start="30" id="questions">
          <p className="home-questions-intro">{home.questions.intro}</p>
          <Questions
            items={home.questions.items.map((item) => ({
              question: item.question,
              answer: item.answer.map((paragraph) => (
                <p key={paragraph}>
                  <RichText text={paragraph} />
                </p>
              )),
            }))}
          />
        </SplitSection>

        <TitledSplit
          id="channels"
          title={home.channels.title}
          link={home.channels.link}
          intro={home.channels.intro}
        >
          <ListRows
            items={socials.map((channel) => ({
              title: channel.label,
              meta: channel.url ? home.channels.live : home.channels.soon,
              href: channel.url ?? undefined,
              external: channel.url !== null,
            }))}
          />
        </TitledSplit>
      </div>
    </PageShell>
  );
}
