import {
  IconBolt,
  IconBrandInstagram,
  IconBrandLinkedin,
  IconCoffee,
  IconFlame,
  IconLink,
  IconMoon,
  IconPhone,
  type TablerIcon,
} from "@tabler/icons-react";

import type { ContactType, DirectoryPace } from "./types";

// Keys are stored on the server, so never rename one; add new keys instead.
export const ICEBREAKER_QUESTIONS: Record<string, string> = {
  dream_project: "If I had unlimited time, I'd build…",
  learn: "This weekend I want to learn…",
  hot_take: "My most controversial tech opinion is…",
  fun_fact: "A fun fact about me is…",
  comfort_food: "My go-to comfort food is…",
};

export const PRESET_INTERESTS = [
  "Accessibility Tech",
  "AI / ML",
  "AR / VR",
  "Climate Tech",
  "Creative Tech & Art",
  "Cybersecurity",
  "Dev Tools & Workflow",
  "Education",
  "Embedded Systems",
  "FinTech & Web3",
  "Game Dev",
  "Health & Wellness",
  "Mobility & Cities",
  "Robotics & Hardware",
  "Social & Community",
];

// Text boxes without the blue focus ring; focus shows as a brighter border.
export const FIELD_CLASS =
  "shadow-none focus-visible:border-ink/40 focus-visible:ring-0";

export const MAX_INTERESTS = 5;
export const MAX_SKILLS = 3;
export const MAX_CONTACTS = 6;

export const PACE_LEVELS: {
  value: DirectoryPace;
  label: string;
  hint: string;
  icon: TablerIcon;
}[] = [
  {
    value: "vibing",
    label: "Just vibing",
    hint: "Here for the people, food and workshops",
    icon: IconCoffee,
  },
  {
    value: "steady",
    label: "Steady build",
    hint: "Shipping something, sleeping too",
    icon: IconMoon,
  },
  {
    value: "locked_in",
    label: "Locked in",
    hint: "Building most of the weekend",
    icon: IconBolt,
  },
  {
    value: "no_sleep",
    label: "No sleep, ship it",
    hint: "In it to win it",
    icon: IconFlame,
  },
];

// Teams are capped at 4 hackers, so you can want at most 3 more.
export const TEAMMATE_OPTIONS = [
  { value: "0", label: "0, I'm just putting my profile out there!" },
  { value: "1", label: "1" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
];

export function teammatesLabel(n: number): string {
  return n === 0
    ? "Not looking for teammates"
    : `Looking for ${n} teammate${n === 1 ? "" : "s"}`;
}

export const PRONOUN_PRESETS = ["he/him", "she/her", "they/them"];

export const CONTACT_TYPES: {
  value: ContactType;
  label: string;
  placeholder: string;
  icon: TablerIcon;
}[] = [
  {
    value: "phone",
    label: "Phone",
    placeholder: "(555) 555-0100",
    icon: IconPhone,
  },
  {
    value: "linkedin",
    label: "LinkedIn",
    placeholder: "linkedin.com/in/you",
    icon: IconBrandLinkedin,
  },
  {
    value: "instagram",
    label: "Instagram",
    placeholder: "@you",
    icon: IconBrandInstagram,
  },
  {
    value: "other",
    label: "Other",
    placeholder: "Handle or link",
    icon: IconLink,
  },
];

export function paceLevel(pace: DirectoryPace | null) {
  return PACE_LEVELS.find((p) => p.value === pace) ?? null;
}

export function contactType(type: ContactType) {
  return CONTACT_TYPES.find((c) => c.value === type) ?? CONTACT_TYPES[3];
}
