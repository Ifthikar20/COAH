import type { Metadata } from "next";
import { HeroStatement, InfoRow, PillLink, SplitSection, TextLink } from "@/components/blocks";
import { PageShell } from "@/components/primitives";
import { ChannelShowcase } from "@/components/site/ChannelShowcase";
import { ChannelLine } from "@/components/site/parts";
import { JOIN_HREF, PAGE_ROUTES, channels } from "@/content/pages";
import { socials } from "@/content/site";

export const metadata: Metadata = {
  title: channels.meta.title,
  description: channels.meta.description,
  alternates: { canonical: PAGE_ROUTES.channels },
};

export default function ChannelsPage() {
  // Built from the channel list, so the two columns always agree with src/content/site.ts.
  const live = socials.filter((channel) => channel.url !== null);
  const soon = socials.filter((channel) => channel.url === null);

  return (
    <PageShell width="full">
      <HeroStatement text={channels.statement} />

      <InfoRow
        items={[
          {
            label: channels.info.liveLabel,
            lines:
              live.length > 0
                ? live.map((channel) => <ChannelLine channel={channel} key={channel.id} />)
                : [channels.info.noneLive],
          },
          {
            label: channels.info.soonLabel,
            lines: soon.length > 0 ? soon.map((channel) => channel.label) : [channels.info.noneSoon],
          },
        ]}
      />

      <ChannelShowcase />

      <SplitSection label={channels.note.label} start="50">
        <p className="cp-note">{channels.note.text}</p>
      </SplitSection>

      <SplitSection label={channels.invite.label} start="50">
        <div className="cp-invite">
          <p className="cp-invite-text">{channels.invite.text}</p>
          <div className="cp-invite-actions">
            <PillLink href={JOIN_HREF}>{channels.invite.action}</PillLink>
            <TextLink href={PAGE_ROUTES.newsletter}>{channels.invite.secondary}</TextLink>
          </div>
        </div>
      </SplitSection>
    </PageShell>
  );
}
