/**
 * Words for the home page. DRAFT copy for the owner to edit.
 *
 * Every line is a statement about the project as it stands today. Nothing here
 * promises a date, a price, a number or a feature that is not decided yet;
 * where something is undecided the copy says so. Keep it that way when editing.
 *
 * Links inside a paragraph are written as [label](/path). Internal paths only.
 * Safe to import from client and server code.
 */

import { consent, operator, retention } from "@/content/legal";

/** One block of running text. May contain [label](/path) links. */
export type RichLine = string;

export const home = {
  /** The page's only h1. */
  title: "Core of a Human",
  /** The small note at the right-hand end of the title row. */
  note: "Not open yet. The waitlist is.",

  overview: {
    label: "What this is",
    lead: "Core of a Human is a new online community for people who share human thoughts and values. The short version is three words long: kind people and story. We want it to be a place where you can say what you really think, hear what someone else has lived through, and be met with kindness either way.",
    body: [
      "It is for anyone who would rather understand a person than win an argument. People who like hearing how others see the world, people with a story of their own, and people who simply want somewhere gentler to spend time online. You don't need to be a writer, and you don't need to have anything figured out.",
      "We're still building it, so there is nothing to log in to yet. What exists today is the waitlist on this page. Joining takes an email address and nothing else: we'll confirm it's yours, then write again to invite you when Core of a Human opens.",
    ],
  },

  details: {
    heading: "(RIGHT NOW)",
    /** The channels row is built from the channel list in src/content/site.ts and inserted after "Newsletter". */
    rows: [
      { label: "Status", value: "Pre-launch, waitlist open" },
      { label: "Opening date", value: "Not set yet" },
      { label: "Newsletter", value: "Planned, optional, not started" },
      { label: "Cost of joining", value: "Nothing" },
      { label: "Who can join", value: `Anyone ${operator.minimumAge} or older` },
      { label: "Your email address", value: "Used only for what you sign up for" },
    ],
  },

  /** The one big sentence that fills in as the reader scrolls. */
  statement:
    "We think most people are kinder than the internet makes them look. Core of a Human is for listening before answering, telling stories honestly, and remembering there is a person on the other side of every screen.",

  /** Two flat panels: a keyword on top, a title and a few plain sentences below. */
  panels: [
    {
      figure: "Next",
      title: "What happens after you join",
      text: `We send a link to the address you entered. Open it within ${retention.confirmationLinkDays} days to confirm your place, and we send a short receipt of what you signed up for. Then it goes quiet: apart from anything you ask us for, the next email is your invitation when Core of a Human opens. If you also asked for the newsletter, it arrives once it starts.`,
    },
    {
      figure: "Never",
      title: "What we won't do with your address",
      text: "We never sell it or share it for advertising. There is no advertising and no tracking on this site. Every email has an unsubscribe link, and you can delete your data whenever you like.",
    },
  ],

  values: {
    title: "What we care about",
    intro:
      "These are intentions, not a rulebook: what we want every part of Core of a Human to be built around.",
    /** Bare rows of large type, as short as they can be. */
    items: ["Kindness", "Listening", "Honest stories", "Being human together"],
    link: { href: "/about", label: "More about us" },
  },

  questions: {
    title: "Questions",
    intro: "Short, straight answers. If something isn't decided yet, we say so.",
    items: [
      {
        question: "What is Core of a Human?",
        answer: [
          "A new online community for people who share human thoughts and values. Our tagline says most of it: kind people and story.",
          "It's being built now. The details of how it will work when it opens aren't final, so we'd rather not describe features we can't promise yet.",
        ],
      },
      {
        question: "Is it open yet?",
        answer: [
          "Not yet. We're pre-launch and haven't set an opening date. The waitlist is open, and everyone on it gets an invitation by email when Core of a Human opens.",
        ],
      },
      {
        question: "What happens after I join the waitlist?",
        answer: [
          `We email a confirmation link to the address you entered. The link works for ${retention.confirmationLinkDays} days. Once you've opened it and confirmed, you're on the list.`,
          `If you never confirm, you're not on the list, we send no reminders, and the unconfirmed sign-up is deleted after ${retention.unconfirmedDays} days.`,
        ],
      },
      {
        question: "Which emails will I get?",
        answer: [
          "If you only join the waitlist: the confirmation email, a short receipt once you've confirmed, and an invitation when we open. Besides those, we only answer what is done with your address on this site: a note if it is entered in the sign-up form again, and a link to your email preferences when one is asked for. Nothing else.",
          "If you also tick the newsletter box: the newsletter, once it starts. It will carry stories, community news and updates on what we launch. It hasn't started, and we haven't decided how often it will go out.",
        ],
      },
      {
        question: "How do I unsubscribe or delete my data?",
        answer: [
          "Every email we send has an unsubscribe link. On the [Email preferences](/preferences) page you can see what you're signed up for, change it, unsubscribe from everything, or delete your data. You can do any of that at any time, and you don't need to tell us why.",
        ],
      },
      {
        question: "What do you do with my email address?",
        answer: [
          "We use it to run the waitlist and, only if you asked for it, to send the newsletter. We never sell it or share it for advertising, and there is no advertising or tracking on this site.",
          "The [Privacy Policy](/privacy) lists exactly what we store, how long we keep it and who handles it for us.",
        ],
      },
      {
        question: "Does it cost anything?",
        answer: [
          "Joining the waitlist costs nothing. How Core of a Human will work once it opens isn't decided yet, and that includes anything to do with money. When it's decided, we'll say so plainly.",
        ],
      },
      {
        question: "Who can join?",
        answer: [
          `Anyone who is ${operator.minimumAge} or older and agrees to the [Terms](/terms). That's the whole requirement.`,
        ],
      },
    ],
  },

  channels: {
    title: "Channels",
    link: { href: "/channels", label: "All channels" },
    intro:
      "Where Core of a Human shows up while we build. Follow along if you'd like to see it take shape.",
    /** The small tag next to each channel name. */
    live: "Live",
    soon: "Soon",
  },
} as const;

/** Wording of the sign-up card that is not consent wording (that lives in src/content/legal.ts). */
export const signupCard = {
  label: "Waitlist open",
  heading: "Join the waitlist",
  /** Shown beside the email field, word for word from the consent record. */
  statement: consent.waitlist,
  emailLabel: "Email address",
  emailPlaceholder: "you@example.com",
  submit: "Join the waitlist",
  submitting: "Joining…",
  newTabHint: "Opens in a new tab",
  sent: {
    label: "One more step",
    heading: "Check your inbox",
    /** The address the visitor typed goes between `before` and `after`. */
    before: "If ",
    after: ` can receive mail, isn't on the list yet and hasn't unsubscribed, we've sent it a link to confirm. The link works for ${retention.confirmationLinkDays} days. Nothing changes until you confirm.`,
  },
  joined: {
    label: "All set",
    heading: "You're on the list",
    before: "We'll email ",
    after: " to invite you when Core of a Human opens.",
  },
  startOver: "Use a different address",
} as const;
