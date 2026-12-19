import { socials } from "@/content/site";

/**
 * The community's channels, from src/content/site.ts. A channel without a URL
 * is not live yet: it is shown as plain text marked "Soon", never as a link.
 */
export function ChannelList({ showHandles = false }: { showHandles?: boolean }) {
  return (
    <ul className="channels">
      {socials.map((channel) => (
        <li key={channel.id}>
          {channel.url ? (
            // Opens in a new tab so a half-filled sign-up form is not lost.
            <a href={channel.url} target="_blank" rel="noopener noreferrer">
              {channel.label}
              {showHandles && channel.handle ? ` ${channel.handle}` : null}
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          ) : (
            <span className="channel-pending">
              {channel.label} <span className="tag">Soon</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
