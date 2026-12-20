/*
 * The Privacy Policy.
 *
 * This document was drafted without legal review. It should be reviewed by a
 * qualified lawyer before launch.
 *
 * Every statement here describes what the code and the operator actually do
 * (see src/lib/waitlist/service.ts, src/lib/db/schema.ts and next.config.ts).
 * Change the policy BEFORE changing the behaviour: adding analytics, an embed,
 * a new provider or a new use of the email address makes this page untrue.
 * The operator's details, the providers and the retention periods come from
 * src/content/legal.ts.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { Fill, PageShell } from "@/components/primitives";
import {
  consent,
  legalDocuments,
  operator,
  representatives,
  retention,
  serviceProviders,
  type ServiceProvider,
} from "@/content/legal";
import { socials } from "@/content/site";
import { ROUTES } from "@/lib/waitlist/contract";
import {
  Contents,
  DataTable,
  EmailAddress,
  ExternalLink,
  LegalPage,
  LegalSection,
  PendingDetailsNotice,
  formatLegalDate,
  listInWords,
} from "../_legal/parts";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What Core of a Human collects when you join the casting list or the newsletter, why, how long we keep it, and how to unsubscribe or delete your data.",
  alternates: { canonical: ROUTES.privacy },
};

const sections = [
  { id: "who-we-are", title: "Who we are" },
  { id: "what-we-collect", title: "What we collect" },
  { id: "why-we-use-it", title: "Why we use it, and on what legal basis" },
  { id: "casting-list-and-newsletter", title: "How the casting list and the newsletter work" },
  { id: "service-providers", title: "Who processes your data for us" },
  { id: "international-transfers", title: "Where your data is processed" },
  { id: "retention", title: "How long we keep it" },
  { id: "your-rights", title: "Your choices and your rights" },
  { id: "cookies-and-tracking", title: "Cookies and tracking" },
  { id: "automated-decisions", title: "Automated decisions" },
  { id: "security", title: "Security" },
  { id: "children", title: "Children" },
  { id: "social-channels", title: "Our social channels and other sites" },
  { id: "regional-information", title: "Information for specific regions" },
  { id: "changes", title: "Changes to this policy" },
  { id: "contact", title: "Contact" },
] as const;

function providerFor(id: ServiceProvider["id"]): ServiceProvider {
  const provider = serviceProviders.find((candidate) => candidate.id === id);
  if (!provider) throw new Error(`No ${id} provider is listed in src/content/legal.ts.`);
  return provider;
}

const hosting = providerFor("hosting");
const database = providerFor("database");
const emailProvider = providerFor("email");

/** Every value that may still be a placeholder; any one of them puts the notice at the top. */
const pendingDetails = [
  operator.legalName,
  operator.postalAddress,
  operator.contactEmail,
  operator.privacyEmail,
  operator.location,
  representatives.eu,
  representatives.uk,
  ...serviceProviders.flatMap(({ company, location, keeps, transferSafeguard }) => [
    company,
    location,
    keeps,
    transferSafeguard,
  ]),
];

const liveChannels = socials.filter((channel) => channel.url !== null).map(({ label }) => label);
const plannedChannels = socials.filter((channel) => channel.url === null).map(({ label }) => label);

const days = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;
const unconfirmedPeriod = days(retention.unconfirmedDays);
const confirmationLinkPeriod = days(retention.confirmationLinkDays);

export default function PrivacyPage() {
  return (
    <PageShell width="wide">
      <LegalPage title="Privacy Policy" lastUpdated={legalDocuments.privacyLastUpdated}>
        <PendingDetailsNotice values={pendingDetails} />

        <Contents sections={sections} />

        <section aria-labelledby="in-short">
          <h2 id="in-short">In short</h2>
          <ul>
            <li>
              We collect your email address to run the casting list, which means emailing you when
              we are looking for people to be in a video, and, only if you tick the box, to send
              you the newsletter. We do not ask for your name or anything else about you.
            </li>
            <li>
              You are on the list only after you confirm through the email we send. A sign-up that
              is never confirmed is deleted after {unconfirmedPeriod}.
            </li>
            <li>
              This site sets no cookies and has no analytics or advertising. Our emails contain no
              tracking pixels and no tracked links.
            </li>
            <li>
              We never sell your data or share it for advertising. A few service providers,{" "}
              <a href="#service-providers">listed below</a>, process it for us.
            </li>
            <li>
              You can unsubscribe from any email, and you can delete your data on the{" "}
              <Link href={ROUTES.preferences}>Email preferences</Link> page.
            </li>
          </ul>
        </section>

        <LegalSection sections={sections} id="who-we-are">
          <p>
            Core of a Human (COAH) is a media company that makes videos and stories about what
            humans are capable of in the age of AI. It is run by{" "}
            <Fill value={operator.legalName} />, based in{" "}
            <Fill value={operator.location} />. In this policy, “we”, “us” and “our” mean that
            operator. We decide why and how your personal data is used, which makes us the
            “controller” under European and UK data protection law.
          </p>
          <dl>
            <dt>Postal address</dt>
            <dd>
              <Fill value={operator.postalAddress} />
            </dd>
            <dt>Privacy questions, requests and complaints</dt>
            <dd>
              <EmailAddress value={operator.privacyEmail} />
            </dd>
            <dt>Anything else</dt>
            <dd>
              <EmailAddress value={operator.contactEmail} />
            </dd>
            <dt>Our representative in the European Union</dt>
            <dd>
              <Fill value={representatives.eu} />
            </dd>
            <dt>Our representative in the United Kingdom</dt>
            <dd>
              <Fill value={representatives.uk} />
            </dd>
          </dl>
          <p>
            We have not appointed a data protection officer. The person who answers at the privacy
            address above is the person in charge of protecting personal information at Core of a
            Human, and deals with every privacy question, request and complaint.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="what-we-collect">
          <h3 id="collect-sign-up">When you sign up</h3>
          <ul>
            <li>Your email address.</li>
            <li>
              Your choices: that you asked to join the casting list, whether you ticked the newsletter
              box, and that you confirmed you are {operator.minimumAge} or older and agree to the{" "}
              <Link href={ROUTES.terms}>Terms</Link>.
            </li>
            <li>The consent text you were shown: its version and its exact wording.</li>
            <li>The date and time, and which page the form was on.</li>
            <li>
              A keyed hash of your IP address. We store this scrambled value in place of the
              address itself, and we still treat it as personal data.
            </li>
            <li>
              Your browser’s user-agent string: the short technical line every browser sends, which
              names the browser and the operating system.
            </li>
          </ul>
          <p>
            Apart from the email address, these items make up your consent record: our proof of what
            you agreed to, when and how.
          </p>

          <h3 id="collect-later">When you confirm, change your choices or unsubscribe</h3>
          <p>
            Each of these steps is added to your consent record with its date and time: confirming
            your address, changing your email preferences, and unsubscribing. We also note when we
            last emailed you and how many emails we sent you recently, so that nobody can use our
            forms to flood your inbox.
          </p>

          <h3 id="collect-visit">When you visit the site</h3>
          <p>
            Like every website, ours receives your IP address, the page you asked for, the time and
            your browser details each time your browser requests a page. Our hosting provider uses
            them to deliver the site and keeps them for a limited time in its technical logs. When a
            form is submitted, we also count requests against the hash of the IP address for a
            short while, to stop automated abuse. We do not use any of this to follow what you do,
            and the site <a href="#cookies-and-tracking">sets no cookies</a>.
          </p>

          <h3 id="collect-messages">When you write to us</h3>
          <p>
            If you email us, we receive your email address and whatever you put in your message.
          </p>

          <h3 id="collect-nothing-else">What we do not collect</h3>
          <p>
            We do not ask for your name, your age or date of birth, your location, or anything
            sensitive such as your health, beliefs or identity. We do not buy or receive data about
            you from anyone else. Please do not send us sensitive information by email.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="why-we-use-it">
          <p>
            We use your data only for the purposes in this table. The legal basis column uses the
            terms of the EU and UK General Data Protection Regulation (GDPR).
          </p>
          <DataTable
            caption="What we use, why, the legal basis, and how long we keep it"
            columns={["Data", "Why we use it", "Legal basis", "How long we keep it"]}
            rows={[
              {
                key: "waitlist",
                cells: [
                  "Your email address and your casting list choice",
                  "To keep you on the casting list and to email you when we are looking for people to be in a video, as the sign-up form says.",
                  "Your consent.",
                  "Until you leave the casting list, unsubscribe or delete your data.",
                ],
              },
              {
                key: "newsletter",
                cells: [
                  "Your email address and your newsletter choice",
                  "To send you the newsletter once it starts, and only if you ticked its box.",
                  "Your separate consent.",
                  "Until you stop the newsletter, unsubscribe or delete your data.",
                ],
              },
              {
                key: "confirmation",
                cells: [
                  "Your email address and the request waiting to be confirmed",
                  "To send one confirmation email, so that only the owner of an address can put it on the list.",
                  "Our legitimate interests: making sure nobody is signed up by someone else, and being able to show that consent was given.",
                  `A sign-up that is never confirmed is deleted after ${unconfirmedPeriod}.`,
                ],
              },
              {
                key: "consent-record",
                cells: [
                  "Your consent record, as described above",
                  "To be able to show what you agreed to and when, and to handle questions, complaints and legal claims about it.",
                  "Our legal obligation to be able to demonstrate consent, and our legitimate interests in answering complaints and claims.",
                  "For as long as we hold your email address. It is deleted together with it.",
                ],
              },
              {
                key: "do-not-email",
                cells: [
                  "Your email address, marked as unsubscribed, with its consent record",
                  "To make sure we do not email you again after you unsubscribe.",
                  "Our legitimate interests, and our legal duty, in respecting your decision to opt out.",
                  "Until you ask us to delete it.",
                ],
              },
              {
                key: "abuse",
                cells: [
                  "The hash of your IP address, and counts of recent requests and emails",
                  "To protect the forms from abuse: limiting how many sign-ups one connection can attempt and how many emails one address can receive.",
                  "Our legitimate interests: keeping the service working and preventing misuse.",
                  "Request counts are deleted within a few days. The email count is part of your record.",
                ],
              },
              {
                key: "hosting-logs",
                cells: [
                  "Your IP address, the page requested, the time and your browser details, in our hosting provider’s technical logs",
                  "To deliver the pages and to keep the site secure.",
                  "Our legitimate interests: running a working, secure website.",
                  <Fill key="keeps" value={hosting.keeps} />,
                ],
              },
              {
                key: "messages",
                cells: [
                  "Messages you send us",
                  "To answer you and to act on your request.",
                  "Our legal obligation when you use your privacy rights; otherwise our legitimate interests in answering the people who write to us.",
                  "As long as we need them to deal with your message and to keep a record of how a request was handled.",
                ],
              },
            ]}
          />
          <p>
            Where the basis is our legitimate interests, you have a{" "}
            <a href="#right-to-object">right to object</a>.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="casting-list-and-newsletter">
          <h3 id="two-steps">Joining takes two steps</h3>
          <p>
            When you submit the sign-up form, we send one email with a link to confirm your address.
            The link opens a page on this site, and you are added to the list only when you press
            the confirm button there. The link works for {confirmationLinkPeriod}. If you never
            confirm, we send no reminder, and the sign-up is deleted automatically after{" "}
            {unconfirmedPeriod}. The same email has a link to remove the address at once, for
            anyone whose address was entered by somebody else.
          </p>
          <p>
            The form answers in the same way whether or not an address is already on the list, so
            that nobody can use it to find out who has joined. If your address is already on the
            list, we send you an email that says so.
          </p>

          <h3 id="two-choices">Two separate choices</h3>
          <p>
            The casting list and the newsletter are separate. Joining the casting list does not
            sign you up for the newsletter, and the newsletter box is never ticked for you. This is
            the wording you see on the form:
          </p>
          <ul>
            <li>
              <strong>Casting list:</strong> “{consent.waitlist}”
            </li>
            <li>
              <strong>Newsletter (optional):</strong> “{consent.newsletter}”
            </li>
          </ul>
          <p>
            Besides those emails, we only send emails that answer something done with your address
            on this site: the confirmation email, a receipt once you have confirmed, a note if your
            address is entered in the form again, and a link to your email preferences when one is
            requested.
          </p>

          <h3 id="withdrawing-consent">Changing your mind</h3>
          <p>You can withdraw your consent at any time. It is as easy as giving it:</p>
          <ul>
            <li>
              Every email we send to people on the list has an unsubscribe link. It opens a page
              with one button: no login and no questions. Many mail apps also show their own
              unsubscribe button next to our emails, and that works too.
            </li>
            <li>
              On the <Link href={ROUTES.preferences}>Email preferences</Link> page you can leave
              the casting list, stop the newsletter, or both. If you have no email from us at hand,
              enter your address there and we will email you a link to your preferences.
            </li>
            <li>
              Or write to us at <EmailAddress value={operator.privacyEmail} />.
            </li>
          </ul>
          <p>
            Unsubscribing takes effect straight away. It does not change the lawfulness of what we
            did with your consent before you withdrew it. What we keep afterwards is explained
            under <a href="#after-unsubscribing">What happens when you unsubscribe</a>.
          </p>

          <h3 id="is-it-required">Do you have to give us your email address?</h3>
          <p>
            No. No law or contract requires it. Without it, though, we cannot put you on the
            casting list or send you the newsletter.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="service-providers">
          <p>
            We use a small number of companies to run this site. They handle your data on our
            behalf and may use it only to provide their service to us.
          </p>
          <DataTable
            caption="The companies that process personal data for us"
            columns={["Provider", "What it does for us", "What data it handles", "Where"]}
            rows={serviceProviders.map((provider) => ({
              key: provider.id,
              cells: [
                <Fill key="company" value={provider.company} />,
                provider.role,
                provider.data,
                <Fill key="location" value={provider.location} />,
              ],
            }))}
          />
          <p>
            <Fill value={emailProvider.company} /> uses further companies of its own to provide its
            service, and publishes{" "}
            <ExternalLink href="https://resend.com/legal/subprocessors">
              the list of those sub-processors
            </ExternalLink>
            .
          </p>
          <p>
            We never sell your personal data, and we never share it with anyone for their own
            marketing or advertising. We do not upload the list to advertising platforms.
          </p>
          <p>
            Beyond the providers above, we would pass personal data on only if the law required us
            to, for example under a court order. If Core of a Human is ever handed over to a new
            operator, your data would pass to them only on the terms of this policy, and we would
            announce the change on this page first.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="international-transfers">
          <p>
            We are based in <Fill value={operator.location} />. Our providers process your data in
            the places shown in <a href="#service-providers">the table above</a>, which may be
            outside the country where you live. Courts and authorities in those places may be able
            to access the data under their own laws.
          </p>
          <p>
            Where the data protection laws of the European Economic Area, the United Kingdom or
            Switzerland apply, data that leaves those places is protected by these safeguards:
          </p>
          <DataTable
            caption="What protects data that leaves Europe"
            columns={["Provider", "Safeguard"]}
            rows={serviceProviders.map((provider) => ({
              key: provider.id,
              cells: [
                <Fill key="company" value={provider.company} />,
                <Fill key="safeguard" value={provider.transferSafeguard} />,
              ],
            }))}
          />
          <p>
            The EU-US Data Privacy Framework is a set of privacy commitments that US companies can
            sign up to, and that the European Commission has recognised as giving adequate
            protection; its UK Extension does the same for data from the United Kingdom. Standard
            Contractual Clauses are contract terms, approved by the European Commission, under
            which the company receiving the data promises to protect it to the European standard.
            For a copy of the safeguards that apply to your data, write to{" "}
            <EmailAddress value={operator.privacyEmail} />.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="retention">
          <DataTable
            caption="How long each kind of data is kept"
            columns={["What", "How long"]}
            rows={[
              {
                key: "unconfirmed",
                cells: [
                  "A sign-up you never confirm",
                  `Deleted automatically after ${unconfirmedPeriod}. The confirmation link stops working after ${confirmationLinkPeriod}.`,
                ],
              },
              {
                key: "subscription",
                cells: [
                  "Your email address and choices while you are on the casting list or the newsletter list",
                  "Until you unsubscribe or delete your data.",
                ],
              },
              {
                key: "consent-record",
                cells: [
                  "Your consent record",
                  "For as long as we hold your email address. It is deleted together with it.",
                ],
              },
              {
                key: "do-not-email",
                cells: [
                  "Your address on the do-not-email list, after you unsubscribe",
                  "Until you ask us to delete it.",
                ],
              },
              {
                key: "request-counts",
                cells: [
                  "Request counts used against abuse, stored against the hash of an IP address",
                  "A few days.",
                ],
              },
              {
                key: "hosting-logs",
                cells: [
                  "Our hosting provider’s technical logs",
                  <Fill key="keeps" value={hosting.keeps} />,
                ],
              },
              {
                key: "email-logs",
                cells: [
                  "Our email provider’s delivery logs",
                  <Fill key="keeps" value={emailProvider.keeps} />,
                ],
              },
              {
                key: "backups",
                cells: [
                  "Backups made by our database provider",
                  <Fill key="keeps" value={database.keeps} />,
                ],
              },
              {
                key: "messages",
                cells: [
                  "Messages you send us",
                  "As long as we need them to deal with your message and to keep a record of how a request was handled.",
                ],
              },
            ]}
          />

          <h3 id="after-unsubscribing">What happens when you unsubscribe</h3>
          <p>
            We stop emailing you at once and keep your address, marked as unsubscribed, together
            with its consent record. That is our do-not-email list. It makes sure that no casting
            or newsletter email goes to your address by mistake, and it lets us show that we
            respected your choice. If your address is typed into the sign-up form again, we send a
            single confirmation email to check that it was you. Unless you confirm, you stay
            unsubscribed.
          </p>

          <h3 id="after-deleting">What happens when you delete your data</h3>
          <p>
            “Delete my data” on the <Link href={ROUTES.preferences}>Email preferences</Link> page
            removes your record and its whole consent history from our database straight away.
            Nothing about you is kept there, not even a do-not-email entry. Copies outside our
            database are not erased by it: the delivery logs of our email provider, the
            technical logs of our hosting provider and the backups expire on the schedules in the
            table above.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="your-rights">
          <h3 id="self-service">What you can do yourself</h3>
          <p>
            The link in any of our emails, or the{" "}
            <Link href={ROUTES.preferences}>Email preferences</Link> page, lets you see what you
            are signed up for, change it, unsubscribe from everything, or delete your data. You do
            not need an account or a password.
          </p>

          <h3 id="rights">Your rights</h3>
          <p>Wherever you live, you can ask us to:</p>
          <ul>
            <li>
              <strong>Give you access:</strong> tell you whether we hold data about you, and send
              you a copy.
            </li>
            <li>
              <strong>Correct it:</strong> fix data about you that is wrong.
            </li>
            <li>
              <strong>Delete it:</strong> erase the data we hold about you.
            </li>
            <li>
              <strong>Stop using it:</strong> withdraw your consent, or have our use of your data
              restricted while a question about it is settled.
            </li>
            <li>
              <strong>Hand it over:</strong> send you the data you gave us in a common,
              machine-readable format.
            </li>
          </ul>
          <p>
            These rights come from laws such as the GDPR. The details differ from country to
            country, but we answer every request in the same way, wherever it comes from.
          </p>

          <h3 id="right-to-object">Your right to object</h3>
          <p>
            Some of what we do rests on our legitimate interests and not on your consent:
            confirming that an address belongs to the person who entered it, keeping proof of
            consent, keeping the do-not-email list, protecting the forms from abuse, and the
            technical logs. You can object to any of these at any time by writing to{" "}
            <EmailAddress value={operator.privacyEmail} />. We will then stop, unless we have
            compelling reasons to continue or need the data for a legal claim, and we will tell you
            what we decided and why.
          </p>

          <h3 id="making-a-request">How to make a request</h3>
          <p>
            Use the <Link href={ROUTES.preferences}>Email preferences</Link> page, or write to{" "}
            <EmailAddress value={operator.privacyEmail} />. To protect your data, we first check
            that a request comes from the person who controls the email address, usually by writing
            to that address. Requests are free. We answer within one month; if a request is complex
            and we need longer, we will tell you so, and why, within that month.
          </p>

          <h3 id="complaints">Complaints</h3>
          <p>
            If you are unhappy with how we have handled your data, please tell us first, at{" "}
            <EmailAddress value={operator.privacyEmail} />. We acknowledge every complaint within
            30 days and tell you the outcome without undue delay. You also have the right to
            complain to a data protection regulator:
          </p>
          <ul>
            <li>
              In the European Union or the European Economic Area: the data protection authority of
              the country where you live or work.
            </li>
            <li>
              In the United Kingdom: the Information Commission (ICO), at{" "}
              <ExternalLink href="https://ico.org.uk/">ico.org.uk</ExternalLink>.
            </li>
            <li>In Switzerland: the Federal Data Protection and Information Commissioner.</li>
            <li>
              In Canada: the Office of the Privacy Commissioner of Canada or, in Quebec, the
              Commission d’accès à l’information.
            </li>
            <li>In Australia: the Office of the Australian Information Commissioner.</li>
          </ul>
        </LegalSection>

        <LegalSection sections={sections} id="cookies-and-tracking">
          <p>
            This site sets no cookies and does not use your browser’s local storage. That is why
            there is no cookie banner: there is nothing to ask your permission for.
          </p>
          <ul>
            <li>There is no analytics and no advertising on this site.</li>
            <li>
              Nothing is loaded from other companies: no third-party scripts, no embedded content,
              and the fonts are served from this site itself.
            </li>
            <li>
              Our emails contain no tracking pixels, and their links are not rewritten to record
              clicks. We cannot see whether you opened an email.
            </li>
            <li>
              The only personal links in our emails are the ones to confirm your address, open your
              email preferences and unsubscribe. Each carries a signed code that points to your
              record, so that the page can act for you without a login. The code does not contain
              your email address. Anyone who has one of these links can use it, so please do not
              forward them.
            </li>
          </ul>
          <p>
            We do not track you over time or across other websites, and no third party collects
            information about your online activity over time and across different websites when you
            use this site. Because there is nothing to switch off, the site behaves in the same way
            whether or not your browser sends a Do Not Track or Global Privacy Control signal.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="automated-decisions">
          <p>We do not use your data for profiling or to make automated decisions about you.</p>
        </LegalSection>

        <LegalSection sections={sections} id="security">
          <p>We keep little data, and we protect what we keep:</p>
          <ul>
            <li>The site is served over an encrypted connection (HTTPS).</li>
            <li>
              IP addresses are hashed with a secret key before anything is stored, and the key is
              kept apart from the database.
            </li>
            <li>
              The links in our emails are signed, so they cannot be guessed or forged, and
              confirmation links expire after {confirmationLinkPeriod}.
            </li>
            <li>
              The pages those links open are kept out of search engines, are not cached, and do not
              pass their address on to other sites.
            </li>
            <li>Email addresses are kept out of our application logs.</li>
            <li>The list itself can be opened only by us, with a password.</li>
          </ul>
          <p>
            No system is perfectly secure. If a security incident puts your data at risk, we will
            tell you and the regulators, as the law requires.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="children">
          <p>
            Our lists are for adults. You must be {operator.minimumAge} or older to join the
            casting list or the newsletter, and
            this site is not directed to children. We do not ask for your age or date of birth; you
            confirm that you are {operator.minimumAge} or older when you sign up. We do not
            knowingly collect data from anyone under {operator.minimumAge}. If you believe someone
            under that age has signed up, write to <EmailAddress value={operator.privacyEmail} />{" "}
            and we will delete the record.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="social-channels">
          <p>
            {liveChannels.length > 0 ? `We are on ${listInWords(liveChannels)}. ` : null}
            {plannedChannels.length > 0
              ? `We plan to be on ${listInWords(plannedChannels)}${liveChannels.length > 0 ? " as well" : ""}. `
              : null}
            This site only links to those services. It does not embed their content or load
            anything from them, so they learn nothing about you from this site unless you follow a
            link.
          </p>
          <p>
            When you visit or interact with one of our channels, the company that runs the service
            decides how your data is used, under its own privacy policy. These services show us
            overall figures about our channels, such as how often a post was viewed. We do not
            connect those figures to the casting list.
          </p>
          <p>We are not responsible for the privacy practices of other sites we link to.</p>
        </LegalSection>

        <LegalSection sections={sections} id="regional-information">
          <h3 id="region-europe">European Economic Area, United Kingdom and Switzerland</h3>
          <p>
            The sections above give the information that the GDPR and its UK and Swiss counterparts
            ask for: <a href="#who-we-are">who the controller is</a>, our{" "}
            <a href="#why-we-use-it">purposes and legal bases</a>,{" "}
            <a href="#service-providers">who receives your data</a>,{" "}
            <a href="#international-transfers">transfers to other countries</a>,{" "}
            <a href="#retention">how long data is kept</a> and{" "}
            <a href="#your-rights">your rights</a>, including the right to complain to a regulator.
          </p>

          <h3 id="region-united-states">United States</h3>
          <p>
            We do not sell your personal information, and we do not share it for targeted
            advertising. In the terms used by California law, we collect identifiers (your email
            address and the hash of your IP address) and internet or network activity information
            (your browser details and which page the form was on). We collect no sensitive personal
            information.
          </p>
          <p>
            The California Consumer Privacy Act and the general privacy laws of other states apply
            to businesses above certain size thresholds, which we do not meet. All the same,
            wherever you live in the United States you can use{" "}
            <a href="#rights">the rights described above</a>.
          </p>
          <p>
            Nevada residents may send a request not to sell their personal information to{" "}
            <EmailAddress value={operator.privacyEmail} />. We do not sell it.
          </p>

          <h3 id="region-canada">Canada</h3>
          <p>
            Your data is processed outside Canada, and so outside Quebec, by the{" "}
            <a href="#service-providers">providers listed above</a>, including in the United
            States. Courts and authorities there may be able to access it under local law. You can
            ask for access to your data, or for a correction, as described under{" "}
            <a href="#your-rights">Your choices and your rights</a>.
          </p>

          <h3 id="region-australia">Australia</h3>
          <p>
            Australian privacy law exempts many small businesses. Whether or not it applies to us,
            you can ask for access to your data, or for a correction, as described under{" "}
            <a href="#your-rights">Your choices and your rights</a>.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="changes">
          <p>
            We will update this policy whenever what we do changes, and before the change is made:
            before we add a provider, for example, or before we collect anything new. The new version
            is posted on this page with a new date at the top. If a change is significant, we will
            post a notice at the top of this page before it takes effect. If we ever want to use
            your email address for a new purpose, we will ask for your consent first.
          </p>
          <p>
            This version has applied since {formatLegalDate(legalDocuments.privacyLastUpdated)}.
          </p>
        </LegalSection>

        <LegalSection sections={sections} id="contact">
          <p>For anything about this policy or your data, write to:</p>
          <address>
            <Fill value={operator.legalName} />
            <br />
            <Fill value={operator.postalAddress} />
            <br />
            <EmailAddress value={operator.privacyEmail} />
          </address>
        </LegalSection>
      </LegalPage>
    </PageShell>
  );
}
