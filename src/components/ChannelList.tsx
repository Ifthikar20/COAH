import { RollText } from "@/components/motion";
import { footer, socials } from "@/content/site";

/**
 * The community's channels, from src/content/site.ts. A channel without a URL
 * is not live yet: it is shown as plain text marked "Soon", never as a link.
 * `linkClassName` is added to each link (the footer uses it for its fading links).
 */
export function ChannelList({
  showHandles = false,
  linkClassName,
}: {
  showHandles?: boolean;
  linkClassName?: string;
}) {
  return (
    <ul className="channel-list">
      {socials.map((channel) => (
        <li key={channel.id}>
          {channel.url ? (
            // Opens in a new tab so a half-filled sign-up form is not lost.
            <a
              className={linkClassName}
              href={channel.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <RollText>
                {showHandles && channel.handle ? `${channel.label} ${channel.handle}` : channel.label}
              </RollText>
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          ) : (
            <span className="channel-upcoming">
              {channel.label} <span className="channel-soon">{footer.channels.pendingLabel}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
