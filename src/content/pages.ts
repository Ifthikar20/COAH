/**
 * The words on the About, Channels, Newsletter and Contact pages.
 *
 * DRAFT COPY for the owner to edit. Every line states something that is true
 * today, or an intention that is worded as one. Nothing here names a launch
 * date, a price beyond "joining costs nothing", a number, a schedule, a person
 * or a partner, because none of those is decided. Where something is open, the
 * copy says so. Keep it that way when you edit.
 *
 * Facts that can change (which channels are live, the minimum age, how long a
 * confirmation link lasts, who the operator is) are NOT typed here: the pages
 * read them from src/content/site.ts and src/content/legal.ts, so this file
 * cannot drift away from them.
 */

import { operator, retention } from "@/content/legal";
import type { SocialChannel } from "@/content/site";

/** Where the calls to action point: the sign-up panel on the home page. */
export const JOIN_HREF = "/#join";

/** The paths of the pages in this file, for links between them and for the sitemap. */
export const PAGE_ROUTES = {
  about: "/about",
  channels: "/channels",
  newsletter: "/newsletter",
  contact: "/contact",
} as const;

/** Shown wherever an address the owner has not filled in yet would otherwise appear. */
export const CONTACT_PENDING = "A contact address will be listed here soon.";

/** Status words used next to a channel, on every page that lists them. */
export const channelStatus = {
  live: "Live",
  soon: "Soon",
} as const;

/* -------------------------------------------------------------------------- */
/* About                                                                      */
/* -------------------------------------------------------------------------- */

export const about = {
  meta: {
    title: "About",
    description:
      "Why Core of a Human exists, what we make, what we care about, and how we treat the email address you give us.",
  },

  /** The opening statement and the page's h1. */
  statement:
    "Core of a Human is a media company. We make videos and stories about what humans are capable of in the age of AI.",

  /** Three short columns under the statement. The channels column is built from site.ts. */
  info: {
    status: {
      label: "Status",
      lines: ["Early days", "Casting is open"],
    },
    joining: {
      label: "To take part",
      lines: ["An email address is all we ask for", `For people aged ${operator.minimumAge} or older`],
    },
    channelsLabel: "Channels",
  },

  /** The row under the divider: a short line on the left, a paragraph and a button on the right. */
  caption: {
    line: "A society of human thought.",
    text: "We are at the very beginning. If you would like to be in one of our videos, sign up for casting: leave your email address and we will email you only about casting, to confirm your address and when we are looking for people. It costs nothing.",
    action: "Sign up for casting",
  },

  /** The big statement that fills in as the reader scrolls. */
  belief:
    "As machines learn to do more of what we used to do, it is worth asking what is left that is ours. We think it is a lot: the ability to imagine, to doubt, to judge, to care, to make something new and to change our minds. Core of a Human is here to put that on camera: real people thinking, imagining and caring, out loud and together.",

  /** Intentions, not features. Each is a short paragraph. */
  values: {
    label: "What we care about",
    items: [
      {
        title: "Thinking for yourself",
        text: "Your own thinking is the point here: half-formed ideas, honest doubts and changed minds included. Nobody needs to have it all figured out.",
      },
      {
        title: "What humans can do",
        text: "Imagination, judgement, empathy, craft, courage. We want to notice and share what people are capable of, in the big moments and the small ones.",
      },
      {
        title: "Human words",
        text: "We are not against tools. But what we care about most are thoughts someone actually had, put in their own words.",
      },
      {
        title: "Thinking together, kindly",
        text: "A society of thought needs disagreement, and disagreement needs kindness. We want people to listen before they answer and stay gentle when they differ.",
      },
      {
        title: "Respect for your attention",
        text: "This site has no tracking and no advertising, and we only send email you asked for. That is true today, and it is how we intend to carry on.",
      },
      {
        title: "Saying what we do not know",
        text: "A lot is still undecided, the date of our first videos included. Where that is the case we would rather say so plainly than guess.",
      },
    ],
  },

  /** One principle, set large in a flat panel. */
  principle: {
    label: "One principle",
    text: "If it does not help people think, imagine or care for themselves, we will not make it.",
  },

  /**
   * Only true entries. The channel entries are built from site.ts; these are
   * the ones that are not channels.
   */
  standing: {
    label: "Where things stand",
    waitlist: { title: "Casting", note: "Open now" },
    newsletter: { title: "Newsletter", note: "Planned, not started" },
    opening: { title: "First videos", note: "No date yet" },
    /** Notes for a channel, by state. The handle is added to a live channel's note. */
    channelLive: "Live now",
    channelSoon: "Coming, no date yet",
  },

  /** Promises the code keeps today. Each one points at where to read more or act. */
  data: {
    label: "How we treat your data",
    items: [
      {
        title: "We confirm it is really you",
        text: "After you sign up we send a link to confirm your address, so nobody can add you to the list but you.",
        link: "privacy",
      },
      {
        title: "Leaving is easy",
        text: "Every email we send has an unsubscribe link. You need no account and no password to use it.",
        link: "preferences",
      },
      {
        title: "You can delete your data",
        text: "Do it yourself on the Email preferences page, or ask us and we will delete the record.",
        link: "preferences",
      },
      {
        title: "Your address is never sold",
        text: "We never sell your data or share it for advertising. This site sets no cookies and runs no analytics.",
        link: "privacy",
      },
    ],
    links: {
      privacy: "Read the Privacy Policy",
      preferences: "Open Email preferences",
    },
  },

  /** Shown only when the operator's legal name is filled in (src/content/legal.ts). */
  operator: {
    label: "Who runs this",
    intro: "Core of a Human is run by",
    contactLink: "Get in touch",
  },

  closing: {
    title: "Casting is open. Come as you are.",
    action: "Sign up for casting",
  },
} as const;

/* -------------------------------------------------------------------------- */
/* Channels                                                                   */
/* -------------------------------------------------------------------------- */

export const channels = {
  meta: {
    title: "Channels",
    description:
      "Where to watch Core of a Human: X today, with YouTube and TikTok on the way.",
  },

  /** The opening statement and the page's h1. */
  statement:
    "Core of a Human makes videos and stories for a few public channels. Here is where to find us today, and where we plan to be next.",

  info: {
    liveLabel: "Live now",
    soonLabel: "Coming",
    /** Shown in a column that would otherwise be empty. */
    noneLive: "Nothing yet",
    noneSoon: "Nothing announced",
  },

  /** The heading above the list, for screen readers and the document outline. */
  listTitle: "All channels",

  /**
   * What each channel is for, in general terms. No schedules and no promises
   * about what will be posted. `live` is used while the channel has a URL in
   * site.ts and `soon` while it has none, so the text never claims a channel
   * that is not there.
   */
  purpose: {
    x: {
      kind: "Short posts",
      live: "X is where Core of a Human speaks in public today: short posts, ideas we are thinking about, and news about our videos. It is the quickest way to see what we sound like.",
      soon: "We plan to use X for short posts, ideas we are thinking about, and news about our videos. The account is not open yet.",
    },
    youtube: {
      kind: "Video",
      live: "YouTube is home to our longer videos: real people thinking out loud, given the time they need.",
      soon: "We plan to make YouTube the home of our longer videos: real people thinking out loud, given the time they need. The channel is not open yet, and we have not set a day for it.",
    },
    tiktok: {
      kind: "Short video",
      live: "TikTok is where we share short videos: quick questions and moments of people thinking.",
      soon: "We plan to use TikTok for short videos: quick questions and moments of people thinking. The account is not open yet, and we will link it here when it is.",
    },
  } satisfies Record<SocialChannel["id"], { kind: string; live: string; soon: string }>,

  /** The label of the button on a live channel. The channel's name is appended. */
  followAction: "Follow on",

  note: {
    label: "Good to know",
    text: "These channels run on other companies' services, which have their own terms and privacy policies. We link to them and never embed them: nothing from those services loads on this site, so they only see you if you follow a link.",
  },

  /** The row that points back to casting and the newsletter. */
  invite: {
    label: "Stay in touch",
    text: "Want to be in one of our videos? Sign up for casting and we will email you when we are looking for people. News in between, such as a new video or channel, is what the newsletter is for. It has not started yet, and you can ask for it when you sign up.",
    action: "Sign up for casting",
    secondary: "About the newsletter",
  },
} as const;

/* -------------------------------------------------------------------------- */
/* Newsletter                                                                 */
/* -------------------------------------------------------------------------- */

const confirmDays = `${retention.confirmationLinkDays} days`;
const unconfirmedDays = `${retention.unconfirmedDays} days`;

export const newsletter = {
  meta: {
    title: "Newsletter",
    description:
      "The Core of a Human newsletter: new videos, stories and updates on what we make. It is optional, it has not started yet, and you can leave at any time.",
  },

  title: "Newsletter",
  /** The small note at the end of the title row. */
  titleNote: "Planned, not started",

  overview: {
    label: "What you get",
    lead: "The Core of a Human newsletter will bring new videos, stories and updates on what we make. It has not started yet. Ask for it now, and the first issue will reach you when it does.",
    body: [
      "It is optional and separate from casting. Signing up for casting never signs you up for the newsletter: it has its own box on the card above, and that box is never ticked for you. If all you want is to hear about casting, leave it empty.",
      "We have not decided how often it will go out, so we will not promise a rhythm. What we can say is how it will treat you: our emails carry no tracking pixels and no tracked links, and every one of them has a link to unsubscribe.",
    ],
  },

  /** The "(DETAILS)" rows. "Who sends it" is added by the page from legal.ts. */
  details: {
    heading: "(DETAILS)",
    contents: {
      label: "Contents",
      value: "New videos, stories and updates on what we make",
    },
    status: { label: "Status", value: "Not started yet" },
    frequency: { label: "How often", value: "Not decided yet" },
    cost: { label: "Cost", value: "Nothing" },
    leaving: {
      label: "How to leave",
      /** Followed by a link to Email preferences. */
      value: "The unsubscribe link in any email, or",
      link: "Email preferences",
    },
    sender: { label: "Who sends it" },
  },

  next: {
    title: "What happens next",
    steps: [
      {
        figure: "01",
        title: "Confirm your address",
        text: `We email you a link to confirm that the address is yours. It works for ${confirmDays}. A sign-up that is never confirmed is deleted after ${unconfirmedDays}.`,
      },
      {
        figure: "02",
        title: "Keep the receipt",
        text: "Once you confirm, one email records what you signed up for. It carries a link to change your choices or delete your data.",
      },
      {
        figure: "03",
        title: "The first issue",
        text: "It arrives when the newsletter starts. We have not set a date. Until then, the only other emails we send you are casting calls, when we are looking for people to be in a video.",
      },
    ],
  },

  /** Answers may hold one link, written by the page: see `link`. */
  questions: {
    title: "Questions",
    items: [
      {
        question: "Does signing up for casting sign me up for the newsletter?",
        answer:
          "No. Casting and the newsletter are separate choices. You only get the newsletter if you tick its box, and it is never ticked for you.",
        link: null,
      },
      {
        question: "When will the first issue arrive?",
        answer:
          "We do not know yet. The newsletter is planned, and we would rather start it properly than quickly. If you asked for it, the first issue reaches you when it begins.",
        link: null,
      },
      {
        question: "Can I add or stop the newsletter later?",
        answer:
          "Yes. The link in any email we send, or the Email preferences page, shows what you are signed up for and lets you change it. You need no account and no password.",
        link: "preferences",
      },
      {
        question: "What do you do with my email address?",
        answer:
          "We use it to send what you asked for and nothing else. We never sell it or share it for advertising. The Privacy Policy has the details.",
        link: "privacy",
      },
      {
        question: "Does it cost anything?",
        answer: "No. Signing up for casting and asking for the newsletter cost nothing.",
        link: null,
      },
      {
        question: "Is there a minimum age?",
        answer: `Yes. Casting and the newsletter are for people aged ${operator.minimumAge} or older, as the Terms say.`,
        link: "terms",
      },
    ],
    links: {
      preferences: "Open Email preferences",
      privacy: "Read the Privacy Policy",
      terms: "Read the Terms",
    },
  },

  smallPrint: {
    title: "The small print",
    text: "Plain documents, written to be read.",
    privacy: "Privacy Policy",
    terms: "Terms",
  },
} as const;

/* -------------------------------------------------------------------------- */
/* Contact                                                                    */
/* -------------------------------------------------------------------------- */

export const contact = {
  meta: {
    title: "Contact",
    description:
      "How to reach Core of a Human: general questions, privacy and data requests, and the channels where you can find us.",
  },

  title: "Contact",

  /** The sentence on the left of the contact block. */
  sentence: "A question, an idea for a video, or a story to share? Write to us.",

  general: {
    label: "General questions",
    /** The line above the address. */
    lead: "Anything about Core of a Human",
  },

  privacy: {
    label: "Privacy and data requests",
    lead: "Your data and your rights",
    /** Followed by a link to Email preferences. */
    selfService: "You can change your choices or delete your data yourself, without writing to us.",
    selfServiceLink: "Open Email preferences",
  },

  operator: {
    label: "Run by",
  },

  channels: {
    label: "Channels",
    allLink: "About our channels",
  },

  closing: {
    title: "Want to be in a video? Casting is open.",
    action: "Sign up for casting",
  },
} as const;
