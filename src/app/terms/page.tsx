/*
 * The Terms of Use.
 *
 * This document was drafted without legal review. It should be reviewed by a
 * qualified lawyer before launch, in particular the sections on liability and
 * governing law.
 *
 * It covers the website, the waitlist and the planned newsletter only. The
 * community needs its own terms and community rules before it opens; nothing
 * here binds anyone to those in advance. There is deliberately no arbitration
 * clause and no class-action waiver.
 * The operator's details and the owner's decisions come from src/content/legal.ts.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { Fill, LegalDocument, PageShell } from "@/components/primitives";
import { consent, legalDocuments, operator, termsSettings } from "@/content/legal";
import { site, socials } from "@/content/site";
import { ROUTES } from "@/lib/waitlist/contract";
import {
  Contents,
  EmailAddress,
  LegalSection,
  PendingDetailsNotice,
  formatLegalDate,
  listInWords,
} from "../_legal/parts";

export const metadata: Metadata = {
  title: "Terms of Use",
  description:
    "The terms for using the Core of a Human website, joining the waitlist and receiving the newsletter.",
  alternates: { canonical: ROUTES.terms },
};

const sections = [
  { id: "about", title: "About these Terms" },
  { id: "eligibility", title: "Who can join" },
  { id: "waitlist", title: "The waitlist" },
  { id: "newsletter", title: "The newsletter" },
  { id: "privacy", title: "Emails and your privacy" },
  { id: "acceptable-use", title: "Acceptable use" },
  { id: "community", title: "The community to come" },
  { id: "what-you-send-us", title: "What you send us" },
  { id: "intellectual-property", title: "Our name, logo and content" },
  { id: "third-party-services", title: "Other services and links" },
  { id: "not-advice", title: "General information, not advice" },
  { id: "no-warranties", title: "No warranties" },
  { id: "liability", title: "Limits on our liability" },
  { id: "ending", title: "Leaving, and ending these Terms" },
  { id: "changes", title: "Changes to these Terms" },
  { id: "governing-law", title: "Governing law and disputes" },
  { id: "general", title: "General" },
  { id: "contact", title: "Contact" },
] as const;

/** Every value that may still be a placeholder; any one of them puts the notice at the top. */
const pendingDetails = [
  operator.legalName,
  operator.postalAddress,
  operator.contactEmail,
  operator.governingLaw,
  termsSettings.liabilityCap,
];

const channelNames = listInWords(socials.map(({ label }) => label));

/** The checkbox wording, quoted in the middle of a sentence, so without its full stop. */
const termsCheckboxLabel = consent.terms.replace(/\.$/, "");

export default function TermsPage() {
  return (
    <PageShell width="wide">
      <LegalDocument title="Terms of Use" lastUpdated={legalDocuments.termsLastUpdated}>
        <PendingDetailsNotice values={pendingDetails} />

        <section aria-labelledby="in-short">
          <h2 id="in-short">In short</h2>
          <ul>
            <li>
              Joining the waitlist is free. It does not guarantee access to Core of a Human, or a
              date.
            </li>
            <li>The newsletter is optional, and you can unsubscribe at any time.</li>
            <li>You must be {operator.minimumAge} or older to join.</li>
            <li>Sign up only yourself, with your own email address, and do not use bots.</li>
            <li>
              The community will have its own rules when it opens. You will be asked to accept them
              before you join it.
            </li>
          </ul>
        </section>

        <Contents sections={sections} />

        <LegalSection sections={sections} id="about">
          <p>
            Core of a Human (COAH) is run by <Fill value={operator.legalName} />,{" "}
            <Fill value={operator.postalAddress} />. In these Terms, “we”, “us” and “our” mean that
            operator. The Terms cover this website, the waitlist and the newsletter, and they are an
            agreement between you and us.
          </p>
          <p>
            You accept them when you tick the box “{termsCheckboxLabel}” on the sign-up form and
            join the waitlist. If you do not agree with them, please do not join. We ask everyone who
            uses this site, whether they join or not, to follow the rules on{" "}
            <a href="#acceptable-use">acceptable use</a>.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="eligibility">
          <p>
            You must be {operator.minimumAge} or older, or the age of majority where you live if
            that is higher. Sign up with an email address that is your own. One sign-up per person
            is enough.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="waitlist">
          <p>
            The waitlist is a list of people who have asked to hear when Core of a Human opens.
            Joining is free, and nothing is being sold.
          </p>
          <p>
            Core of a Human is not open yet. Joining the waitlist does not guarantee that you will
            get access, a particular place in line, an opening date or any particular feature. We
            may invite people in any order and at different times, and we may change, pause or
            close the waitlist at any time.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="newsletter">
          <p>
            The newsletter is optional. You receive it only if you tick its separate box when you
            sign up, or switch it on later in your{" "}
            <Link href={ROUTES.preferences}>email preferences</Link>, and you do not need it to
            keep your place on the waitlist.
          </p>
          <p>
            The newsletter is planned and has not started yet. What it contains and how often it is
            sent may change. It is free, and you can unsubscribe at any time with the link in any
            email or on the Email preferences page.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="privacy">
          <p>
            We email you only as described on the sign-up form and in our{" "}
            <Link href={ROUTES.privacy}>Privacy Policy</Link>. The Privacy Policy explains what we
            collect, why, how long we keep it, and how to unsubscribe or delete your data. It is
            information for you, not something you are asked to agree to.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="acceptable-use">
          <p>Please use this site fairly. You agree not to:</p>
          <ul>
            <li>sign up anyone but yourself, or use an email address that is not yours;</li>
            <li>use bots, scripts or other automated means to submit the forms;</li>
            <li>probe, overload or disrupt the site, or try to get round its security;</li>
            <li>copy or collect the site’s content by automated means;</li>
            <li>use the site for anything unlawful;</li>
            <li>pretend to be Core of a Human, or suggest that we endorse you.</li>
          </ul>
          <p>
            We may remove sign-ups that break these rules and block further attempts. You are
            responsible for losses that you cause us by breaking them.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="community">
          <p>
            These Terms do not cover the Core of a Human community itself, which is not open yet.
            When it opens, it will have its own community rules and updated terms. You will be
            asked to read and accept them before you join, and you are free to say no. Nothing in
            these Terms promises what the community will include.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="what-you-send-us">
          <p>
            If you send us ideas or feedback, they stay yours, and you allow us to use them freely,
            without payment or any other obligation, to improve Core of a Human. We will not
            publish a personal story you send us, or your name, without asking you first. Please do
            not send us anything confidential.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="intellectual-property">
          <p>
            The name Core of a Human, the [{site.shortName}] logo, and the text and design of this
            site belong to <Fill value={operator.legalName} /> or to those who license them to us.
            You are welcome to read the site and to share links to it. Without our written
            permission, please do not use our name or logo in a way that suggests you speak for us
            or that we endorse you, and do not reuse the site’s content commercially.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="third-party-services">
          <p>
            Our channels are, or will be, on services run by other companies: {channelNames}. Each
            of those services has its own terms and its own privacy policy, and those, not these
            Terms, govern what happens there. We do not control those services and are not
            responsible for them, or for any other site we link to.
          </p>
          <p>
            The names of those services are trademarks of their owners. We mention them only to
            say where to find us; they do not sponsor or endorse Core of a Human, and we are not
            affiliated with them.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="not-advice">
          <p>
            What we publish on this site, in our emails and on our channels is general information
            and personal opinion. It is not medical, mental-health, legal, financial or other
            professional advice, and it does not replace such advice.
          </p>
          <p>
            Core of a Human is not a crisis service. If you or someone else is in danger, contact
            your local emergency services. In the United States, you can call or text 988 to reach
            the Suicide and Crisis Lifeline.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="no-warranties">
          <p>
            The site, the waitlist and the newsletter are free, and we provide them “as is” and “as
            available”. As far as the law allows, we make no promise that they will always be
            available, free of errors or suited to a particular purpose. This does not affect any
            right the law gives you that cannot be set aside by agreement.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="liability">
          <p>
            Nothing in these Terms excludes or limits liability that cannot be excluded or limited
            under the law of the country where you live. That includes liability for death or
            personal injury caused by negligence, for fraud, for deliberate wrongdoing, and under
            consumer guarantees that cannot be excluded.
          </p>
          <p>Subject to that, and to the fullest extent permitted by law:</p>
          <ul>
            <li>
              we are not liable for indirect or consequential loss, or for loss of profit, revenue,
              data or goodwill, arising from your use of the site, the waitlist or the newsletter,
              or from not being able to use them;
            </li>
            <li>
              we are not liable for events outside our reasonable control, or for the services of
              other companies;
            </li>
            <li>
              our total liability to you for all claims connected with these Terms is limited to{" "}
              <Fill value={termsSettings.liabilityCap} />.
            </li>
          </ul>
          <p>
            If you are a consumer, these limits apply only as far as the law where you live allows.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="ending">
          <p>
            You can leave at any time by unsubscribing or by deleting your data on the{" "}
            <Link href={ROUTES.preferences}>Email preferences</Link> page. We may remove a sign-up
            that breaks these Terms, and we may pause or close the site, the waitlist or the
            newsletter at any time. The sections on our name and content, warranties, liability
            and governing law continue to apply afterwards.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="changes">
          <p>
            We may update these Terms, for example when the newsletter starts or when the law
            changes. The new version is posted on this page with a new date at the top and applies
            from that date. It never applies to things that happened before. If a change is
            significant, we will post a notice at the top of this page before it takes effect. If
            you do not agree with a change, you can leave at any time.
          </p>
          <p>
            This version has applied since {formatLegalDate(legalDocuments.termsLastUpdated)}.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="governing-law">
          <p>
            These Terms are governed by the laws of <Fill value={operator.governingLaw} />, and
            disputes about them can be brought before the courts there.
          </p>
          <p>
            If you are a consumer, this choice does not take away the protection of the mandatory
            laws of the country where you live, and you may also bring a claim in your local
            courts.
          </p>
          <p>
            If something has gone wrong, please <a href="#contact">write to us</a> first. We would
            like the chance to put it right.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="general">
          <p>
            These Terms, together with the wording on the sign-up form, are the whole agreement
            between you and us about the site, the waitlist and the newsletter. If a court finds
            part of them invalid, the rest still applies. If we do not enforce a term straight
            away, we may still enforce it later. If Core of a Human passes to a new operator, we
            may transfer these Terms to that operator, and your rights stay the same. You may not
            pass your place on the waitlist to someone else.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="contact">
          <p>For anything about these Terms, write to:</p>
          <address>
            <Fill value={operator.legalName} />
            <br />
            <Fill value={operator.postalAddress} />
            <br />
            <EmailAddress value={operator.contactEmail} />
          </address>
        </LegalSection>
      </LegalDocument>
    </PageShell>
  );
}
