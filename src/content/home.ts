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
  note: "A media company for the age of AI.",

  overview: {
    label: "What this is",
    lead: "Core of a Human is a media company. We make videos and stories about what humans are capable of in the age of AI: real people thinking out loud, imagining, disagreeing kindly and changing their minds. A society of human thought, on camera.",
    body: [
      "As machines write, answer and decide more of what we see, we think the most interesting thing to film is people: what they imagine, how they judge, how they care, and what happens when they think together. You don't need to be an expert or against technology to take part. You only need to bring your own thinking.",
      "We're at the beginning. Our channels are listed further down this page. If you'd like to be in one of our videos, sign up for casting above: it takes an email address and nothing else. We'll confirm it's yours, then write when we're looking for people.",
    ],
  },

  /** The one big sentence that fills in as the reader scrolls. */
  statement:
    "Machines can now write, draw and answer almost anything. That makes one question more interesting, not less: what are humans capable of? Core of a Human puts that question in front of a camera and lets people answer it in their own words.",

  questions: {
    title: "Questions",
    intro: "Short, straight answers. If something isn't decided yet, we say so.",
    items: [
      {
        question: "What is Core of a Human?",
        answer: [
          "A media company. We make videos and stories about what humans are capable of in the age of AI: people thinking for themselves, sharing what they think, and listening to each other.",
          "We're early. We'd rather not describe shows we haven't announced yet.",
        ],
      },
      {
        question: "Where can I watch?",
        answer: [
          "On our channels, listed at the bottom of this page. Some are live and some are still coming; we link each one when it's ready.",
        ],
      },
      {
        question: "What happens after I sign up for casting?",
        answer: [
          `We email a confirmation link to the address you entered. The link works for ${retention.confirmationLinkDays} days. Once you've opened it and confirmed, you're on the casting list.`,
          "Signing up doesn't guarantee you'll be asked. When we're looking for people for a video, we email you what it involves, and you decide then whether to take part.",
          `If you never confirm, you're not on the list, we send no reminders, and the unconfirmed sign-up is deleted after ${retention.unconfirmedDays} days.`,
        ],
      },
      {
        question: "Which emails will I get?",
        answer: [
          "If you only sign up for casting: the confirmation email, a short receipt once you've confirmed, and an email when we're looking for people to be in a video. Besides those, we only answer what is done with your address on this site: a note if it is entered in the sign-up form again, and a link to your email preferences when one is asked for. Nothing else.",
          "If you also tick the newsletter box: the newsletter, once it starts. It will carry new videos, stories and updates on what we make. It hasn't started, and we haven't decided how often it will go out.",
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
          "We use it to run the casting list and, only if you asked for it, to send the newsletter. We never sell it or share it for advertising, and there is no advertising or tracking on this site.",
          "The [Privacy Policy](/privacy) lists exactly what we store, how long we keep it and who handles it for us.",
        ],
      },
      {
        question: "Does it cost anything?",
        answer: [
          "No. Signing up for casting and asking for the newsletter cost nothing.",
        ],
      },
      {
        question: "Who can sign up?",
        answer: [
          `Anyone who is ${operator.minimumAge} or older and agrees to the [Terms](/terms). That's the whole requirement.`,
        ],
      },
    ],
  },

  channels: {
    title: "Channels",
    link: { href: "/channels", label: "All channels" },
    intro: "Where to watch Core of a Human. Follow along to see what we make.",
    /** The small tag next to each channel name. */
    live: "Live",
    soon: "Soon",
  },
} as const;

/** Wording of the sign-up card that is not consent wording (that lives in src/content/legal.ts). */
export const signupCard = {
  label: "Casting open",
  heading: "Be in a video",
  /** Shown beside the email field, word for word from the consent record. */
  statement: consent.waitlist,
  emailLabel: "Email address",
  emailPlaceholder: "you@example.com",
  submit: "Sign up for casting",
  submitting: "Signing up…",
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
    heading: "You're on the casting list",
    before: "We'll email ",
    after: " when we're looking for people to be in a video.",
  },
  startOver: "Use a different address",
} as const;
