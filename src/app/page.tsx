import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { WaitlistCard } from "@/components/WaitlistCard";
import { home, socials } from "@/content/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

type Fact = { term: string; value: string; note: string };

/**
 * Built from the channel list so the page cannot claim a channel is live (or
 * still coming) after src/content/site.ts says otherwise.
 */
function channelsFact(): Fact {
  const names = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
  const live = socials.filter((channel) => channel.url !== null).map((channel) => channel.label);
  const soon = socials.filter((channel) => channel.url === null).map((channel) => channel.label);
  const are = (labels: string[]) => (labels.length === 1 ? "is" : "are");

  return {
    term: "Channels",
    value: live.length > 0 ? `Live on ${names.format(live)}` : "Coming soon",
    note:
      soon.length > 0
        ? `${names.format(soon)} ${are(soon)} coming soon.`
        : "Follow along while you wait.",
  };
}

export default function Home() {
  const facts: Fact[] = [...home.facts, channelsFact()];

  return (
    <div className="page">
      <SiteHeader />
      {/* tabIndex lets the skip link move keyboard focus here, not just the scroll position. */}
      <main id="main" tabIndex={-1}>
        <section className="intro container" aria-labelledby="intro-title">
          <p className="label">{home.label}</p>
          <h1 className="display" id="intro-title">
            {home.headline}
          </h1>
          <p className="lede">{home.intro}</p>
        </section>

        <div className="container">
          <WaitlistCard />
        </div>

        <section className="facts container" aria-labelledby="facts-title">
          <h2 className="visually-hidden" id="facts-title">
            Where things stand
          </h2>
          <dl className="fact-list">
            {facts.map((fact) => (
              <div className="fact" key={fact.term}>
                <dt className="label">{fact.term}</dt>
                <dd>
                  <span className="fact-value">{fact.value}</span>
                  <span className="fact-note">{fact.note}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
