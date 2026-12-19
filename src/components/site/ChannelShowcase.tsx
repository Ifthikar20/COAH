import type { ReactNode } from "react";
import { BlurInText, Reveal, RollText, motionClass } from "@/components/motion";
import { channels as copy, channelStatus } from "@/content/pages";
import { socials } from "@/content/site";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * One large flat panel per channel in src/content/site.ts, in the reference's
 * "title, tag, status" pattern without its photographs: a mono index and the
 * channel's state on top, the name set very large, then what kind of channel
 * it is, a paragraph on what it is for, and a button on a channel that exists.
 *
 * The tone follows the state, so a channel that goes live changes with no
 * design work: black for a live channel, the flat grey for one that is still
 * coming. The state is always written as well ("Live", "Soon").
 *
 * Like the reference's cards, a live channel's whole panel is one link (it
 * opens the channel in a new tab); hovering or focusing it grows the name a
 * little and rolls the button's label. A channel without a URL is not a link
 * and does not react.
 *
 * The reference stacks window-high sticky photo panels here. Built with flat
 * tones in place of the photographs, three screens of flat colour read as
 * empty, so the panels are shorter, rounded like the reference's image panels,
 * and laid out in its image-stack rhythm: one across, then two side by side.
 */
export function ChannelShowcase() {
  const total = socials.length;

  return (
    <section className="cp-channels" aria-labelledby="channels-list-title">
      <h2 className="visually-hidden" id="channels-list-title">
        {copy.listTitle}
      </h2>
      <ol className="cp-channel-list">
        {socials.map((channel, index) => {
          const live = channel.url !== null;
          const purpose = copy.purpose[channel.id];

          const content: ReactNode = (
            <>
              <span className="cp-channel-top t-mono">
                <span aria-hidden="true">
                  {two(index + 1)} / {two(total)}
                </span>
                <span>{live ? channelStatus.live : channelStatus.soon}</span>
              </span>

              <span className={`cp-channel-name ${motionClass.cardZoom}`}>
                <BlurInText as="h3" text={channel.label} className="cp-channel-name-text" />
              </span>

              <span className="cp-channel-body">
                <span className="cp-channel-meta">
                  <span>{purpose.kind}</span>
                  {channel.handle ? (
                    <>
                      <span className="cp-dot" aria-hidden="true" />
                      <span>{channel.handle}</span>
                    </>
                  ) : null}
                </span>
                <span className="cp-channel-text">{live ? purpose.live : purpose.soon}</span>
                {live ? (
                  <span className="cp-channel-action">
                    <span className="pill" data-variant="on-dark">
                      <RollText>{`${copy.followAction} ${channel.label}`}</RollText>
                    </span>
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </span>
                ) : null}
              </span>
            </>
          );

          return (
            <Reveal as="li" className="cp-channel-item" key={channel.id}>
              {channel.url ? (
                <a
                  className={`cp-channel ${motionClass.card}`}
                  data-state="live"
                  href={channel.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {content}
                </a>
              ) : (
                <div className="cp-channel" data-state="soon">
                  {content}
                </div>
              )}
            </Reveal>
          );
        })}
      </ol>
    </section>
  );
}
