import type { Metadata } from "next";
import {
  Body,
  DetailRows,
  FlatPanels,
  Lead,
  ListRows,
  PageTitle,
  PillLink,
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

const names = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/**
 * Built from the channel list so the page cannot claim a channel is live (or
 * still coming) after src/content/site.ts says otherwise.
 */
function channelsSummary(): string {
  const live = socials.filter((channel) => channel.url !== null).map((channel) => channel.label);
  const soon = socials.filter((channel) => channel.url === null).map((channel) => channel.label);
  const parts = [
    live.length > 0 ? `${names.format(live)} now` : null,
    soon.length > 0 ? `${names.format(soon)} soon` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : "None yet";
}

function detailRows() {
  const rows: { label: string; value: string }[] = [...home.details.rows];
  const afterNewsletter = rows.findIndex((row) => row.label === "Newsletter") + 1;
  rows.splice(afterNewsletter || rows.length, 0, { label: "Channels", value: channelsSummary() });
  return rows;
}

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
          <DetailRows heading={home.details.heading} rows={detailRows()} />
        </SplitSection>

        <Statement text={home.statement} />

        <FlatPanels items={[...home.panels]} />

        <TitledSplit id="values" title={home.values.title} intro={home.values.intro}>
          <ListRows items={home.values.items.map((title) => ({ title }))} />
          <PillLink href={home.values.link.href}>{home.values.link.label}</PillLink>
        </TitledSplit>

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
