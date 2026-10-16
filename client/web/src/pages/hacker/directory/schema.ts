import { z } from "zod";

import { MAX_CONTACTS, MAX_INTERESTS, MAX_SKILLS } from "./constants";

const contactSchema = z
  .object({
    type: z.enum(["phone", "linkedin", "instagram", "other"]),
    label: z.string().trim().max(30),
    value: z.string().trim().min(1, "Fill this in or remove it").max(200),
  })
  .refine((c) => c.type !== "other" || c.label.length > 0, {
    path: ["label"],
    message: "Name this contact",
  });

export const directoryProfileSchema = z
  .object({
    display_name: z
      .string()
      .trim()
      .min(1, "Add the name people should call you")
      .max(40, "Keep it under 40 characters"),
    pronouns: z.string().trim().max(30),
    title: z.string().trim().max(60, "Keep it under 60 characters").optional(),
    icebreaker_question: z.string(),
    icebreaker_answer: z
      .string()
      .trim()
      .max(280, "Keep it under 280 characters"),
    skills: z
      .array(z.string().trim().max(40, "Keep each skill short"))
      .max(MAX_SKILLS),
    interests: z
      .array(z.string().trim().min(1).max(40))
      .max(MAX_INTERESTS, `Pick up to ${MAX_INTERESTS}`),
    pace: z.enum(["vibing", "steady", "locked_in", "no_sleep"]).nullable(),
    teammates_wanted: z.number().int().min(0).max(3).nullable(),
    contacts: z.array(contactSchema).max(MAX_CONTACTS),
    discord_username: z.string().trim().max(40).optional(),
    /** Sponsors' own LinkedIn field; saved as the first contact. */
    linkedin: z.string().trim().max(200).optional(),
  })
  .refine((v) => !v.icebreaker_answer || v.icebreaker_question, {
    path: ["icebreaker_question"],
    message: "Choose a question to answer",
  })
  .refine((v) => !v.icebreaker_question || v.icebreaker_answer, {
    path: ["icebreaker_answer"],
    message: "Write your answer",
  });

export type DirectoryProfileValues = z.infer<typeof directoryProfileSchema>;
