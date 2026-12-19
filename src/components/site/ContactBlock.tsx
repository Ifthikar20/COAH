import { TextLink } from "@/components/blocks";
import { Reveal } from "@/components/motion";
import { CONTACT_PENDING, PAGE_ROUTES, contact } from "@/content/pages";
import { socials } from "@/content/site";
import { ROUTES } from "@/lib/waitlist/contract";
import { ChannelLine, MailLink, operatorDetails } from "./parts";

/**
 * The contact block: one sentence on the left and, in a column that starts at
 * 40%, a wrapping grid of contact units (label, a larger line, then the
 * details), as on the reference's contact page. There is no form.
 *
 * Only things that exist are listed. An address the owner has not filled in
 * yet is replaced by a sentence saying so, never by a placeholder.
 */
export function ContactBlock() {
  const details = operatorDetails();
  const operatorLines = [details.postalAddress, details.location].filter(
    (line): line is string => line !== null,
  );

  return (
    <section className="cp-contact" aria-labelledby="contact-sentence">
      <h2 className="cp-contact-sentence" id="contact-sentence">
        {contact.sentence}
      </h2>

      <div className="cp-units">
        <Reveal className="cp-unit">
          <h3 className="cp-unit-label">{contact.general.label}</h3>
          <p className="cp-unit-lead">{contact.general.lead}</p>
          <p className="cp-unit-line">
            {details.contactEmail ? <MailLink address={details.contactEmail} /> : CONTACT_PENDING}
          </p>
        </Reveal>

        <Reveal className="cp-unit">
          <h3 className="cp-unit-label">{contact.privacy.label}</h3>
          <p className="cp-unit-lead">{contact.privacy.lead}</p>
          <p className="cp-unit-line">
            {details.privacyEmail ? <MailLink address={details.privacyEmail} /> : CONTACT_PENDING}
          </p>
          <p className="cp-unit-note">{contact.privacy.selfService}</p>
          <p className="cp-unit-action">
            <TextLink href={ROUTES.preferences}>{contact.privacy.selfServiceLink}</TextLink>
          </p>
        </Reveal>

        {details.legalName ? (
          <Reveal className="cp-unit">
            <h3 className="cp-unit-label">{contact.operator.label}</h3>
            <p className="cp-unit-lead">{details.legalName}</p>
            {operatorLines.map((line) => (
              <p className="cp-unit-line" key={line}>
                {line}
              </p>
            ))}
          </Reveal>
        ) : null}

        <Reveal className="cp-unit">
          <h3 className="cp-unit-label">{contact.channels.label}</h3>
          <ul className="cp-unit-list">
            {socials.map((channel) => (
              <li key={channel.id}>
                <ChannelLine channel={channel} />
              </li>
            ))}
          </ul>
          <p className="cp-unit-action">
            <TextLink href={PAGE_ROUTES.channels}>{contact.channels.allLink}</TextLink>
          </p>
        </Reveal>
      </div>
    </section>
  );
}
