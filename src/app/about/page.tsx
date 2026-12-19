import type { Metadata } from "next";
import {
  ClosingCta,
  HeroStatement,
  InfoRow,
  PillLink,
  SplitSection,
  Statement,
  TextLink,
} from "@/components/blocks";
import { PageShell } from "@/components/primitives";
import {
  CaptionRow,
  ChannelLine,
  Divider,
  ItemGrid,
  MailLink,
  PrinciplePanel,
  operatorDetails,
  type Item,
} from "@/components/site/parts";
import { JOIN_HREF, PAGE_ROUTES, about } from "@/content/pages";
import { socials } from "@/content/site";
import { ROUTES } from "@/lib/waitlist/contract";

export const metadata: Metadata = {
  title: about.meta.title,
  description: about.meta.description,
  alternates: { canonical: PAGE_ROUTES.about },
};

/**
 * "Where things stand", built from the channel list so the page cannot say a
 * channel is live (or still coming) after src/content/site.ts says otherwise.
 */
function standingItems(): Item[] {
  const { waitlist, newsletter, opening, channelLive, channelSoon } = about.standing;
  const channelItems = socials.map((channel) => ({
    title: channel.label,
    note: channel.url
      ? [channelLive, channel.handle].filter(Boolean).join(", ")
      : channelSoon,
  }));
  return [waitlist, ...channelItems, newsletter, opening];
}

const dataLinkTargets = {
  privacy: ROUTES.privacy,
  preferences: ROUTES.preferences,
} as const;

export default function AboutPage() {
  const operator = operatorDetails();

  const dataItems: Item[] = about.data.items.map((item) => ({
    title: item.title,
    text: item.text,
    action: <TextLink href={dataLinkTargets[item.link]}>{about.data.links[item.link]}</TextLink>,
  }));

  return (
    <PageShell width="full">
      <HeroStatement text={about.statement} />

      <InfoRow
        items={[
          { label: about.info.status.label, lines: [...about.info.status.lines] },
          { label: about.info.joining.label, lines: [...about.info.joining.lines] },
          {
            label: about.info.channelsLabel,
            lines: socials.map((channel) => <ChannelLine channel={channel} key={channel.id} />),
          },
        ]}
      />

      {/* Where the reference has a photograph: the divider, then straight to the caption row. */}
      <Divider />
      <CaptionRow line={about.caption.line}>
        <p>{about.caption.text}</p>
        <PillLink href={JOIN_HREF}>{about.caption.action}</PillLink>
      </CaptionRow>

      <Statement text={about.belief} size="md" />

      <SplitSection label={about.values.label} start="40">
        <ItemGrid items={about.values.items} />
      </SplitSection>

      <PrinciplePanel label={about.principle.label} text={about.principle.text} />

      <SplitSection label={about.standing.label} start="40">
        <ItemGrid items={standingItems()} />
      </SplitSection>

      <SplitSection label={about.data.label} start="40">
        <ItemGrid items={dataItems} columns={1} />
      </SplitSection>

      {/* Only once the owner has filled in who the operator is. Never a placeholder. */}
      {operator.legalName ? (
        <SplitSection label={about.operator.label} start="40">
          <div className="cp-operator">
            <p className="cp-operator-intro">{about.operator.intro}</p>
            <p className="cp-operator-name">{operator.legalName}</p>
            {operator.location ? <p className="cp-operator-line">{operator.location}</p> : null}
            {operator.contactEmail ? (
              <p className="cp-operator-line">
                <MailLink address={operator.contactEmail} />
              </p>
            ) : null}
            <p className="cp-operator-action">
              <TextLink href={PAGE_ROUTES.contact}>{about.operator.contactLink}</TextLink>
            </p>
          </div>
        </SplitSection>
      ) : null}

      <ClosingCta title={about.closing.title} href={JOIN_HREF} label={about.closing.action} />
    </PageShell>
  );
}
