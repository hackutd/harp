import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconBrandDiscord,
  IconChevronLeft,
  IconLock,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { FormDropdown } from "@/components/FormDropdown";
import { ProfilePhotoEditor } from "@/components/ProfilePhotoEditor";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { errorAlert } from "@/shared/lib/api";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import {
  fetchMyDirectoryProfile,
  saveMyDirectoryProfile,
  setMyDirectoryHidden,
} from "./api";
import { Polaroid } from "./components/Polaroid";
import {
  CONTACT_TYPES,
  FIELD_CLASS,
  ICEBREAKER_QUESTIONS,
  MAX_CONTACTS,
  MAX_INTERESTS,
  MAX_SKILLS,
  PACE_LEVELS,
  PRESET_INTERESTS,
  PRONOUN_PRESETS,
  TEAMMATE_OPTIONS,
} from "./constants";
import { directoryProfileSchema, type DirectoryProfileValues } from "./schema";
import { useDirectoryStore } from "./store";
import type { DirectoryMe, DirectoryMember } from "./types";
import { memberInitials, useDirectoryBase } from "./utils";

// Roomier fields than the default Input, for a form people fill in once.
const INPUT_CLASS = cn(FIELD_CLASS, "h-11 px-3.5 text-base md:text-base");
const TEXTAREA_CLASS = cn(FIELD_CLASS, "px-3.5 py-2.5 text-base md:text-base");

const chipClass = (selected: boolean) =>
  cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-light transition-colors",
    selected
      ? "border-transparent bg-tide text-white hover:bg-tide-hover"
      : "border-ink/10 text-ink/65 hover:text-ink",
  );

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-ink/10 bg-surface p-5">
      <h2 className="text-base font-normal text-ink">{title}</h2>
      {hint && <p className="mt-1 text-sm font-light text-ink/65">{hint}</p>}
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-400">{message}</p> : null;
}

// Sponsors get LinkedIn as its own field: their first LinkedIn contact.
function toValues(me: DirectoryMe, sponsor: boolean): DirectoryProfileValues {
  const m = me.member;
  const linkedinAt = sponsor
    ? m.contacts.findIndex((c) => c.type === "linkedin")
    : -1;
  return {
    display_name: m.display_name ?? m.first_name ?? "",
    pronouns: m.pronouns ?? "",
    title: m.title ?? "",
    icebreaker_question: m.icebreaker_question ?? "",
    icebreaker_answer: m.icebreaker_answer ?? "",
    // Always three inputs; blanks are dropped on save.
    skills: [...m.skills, "", "", ""].slice(0, MAX_SKILLS),
    interests: m.interests,
    pace: m.pace,
    teammates_wanted: m.teammates_wanted,
    contacts: m.contacts
      .filter((_, i) => i !== linkedinAt)
      .map((c) => ({
        type: c.type,
        label: c.label ?? "",
        value: c.value,
      })),
    discord_username: me.discord_locked ? undefined : (m.discord ?? ""),
    linkedin: sponsor ? (m.contacts[linkedinAt]?.value ?? "") : undefined,
  };
}

export default function DirectoryProfilePage() {
  const navigate = useNavigate();
  const photoUrl = useUserStore((s) => s.user?.profilePictureUrl ?? null);
  // Pace and teammates are about hacking; organizers and sponsors get a title.
  const hacker = useUserStore((s) => s.user?.role === "hacker");
  const sponsor = useUserStore((s) => s.user?.role === "sponsor");
  const base = useDirectoryBase();
  const replaceMember = useDirectoryStore((s) => s.replaceMember);
  const [me, setMe] = useState<DirectoryMe | null>(null);
  const [customInterest, setCustomInterest] = useState("");
  const [togglingHidden, setTogglingHidden] = useState(false);
  const [confirmingHide, setConfirmingHide] = useState(false);

  const form = useForm<DirectoryProfileValues>({
    resolver: zodResolver(directoryProfileSchema),
  });
  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = form;
  const contacts = useFieldArray({ control, name: "contacts" });

  useEffect(() => {
    const controller = new AbortController();
    void fetchMyDirectoryProfile(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setMe(res.data);
        reset(toValues(res.data, sponsor));
      } else {
        errorAlert(res);
        navigate(base, { replace: true });
      }
    });
    return () => controller.abort();
  }, [navigate, reset, base, sponsor]);

  const values = useWatch({ control });
  const interests = values.interests ?? [];
  const customInterests = interests.filter(
    (i) => !PRESET_INTERESTS.includes(i),
  );

  const toggleInterest = (interest: string) => {
    if (interests.includes(interest)) {
      setValue(
        "interests",
        interests.filter((i) => i !== interest),
        { shouldDirty: true },
      );
    } else if (interests.length < MAX_INTERESTS) {
      setValue("interests", [...interests, interest], { shouldDirty: true });
    } else {
      toast.error(`Pick up to ${MAX_INTERESTS} interests`);
    }
  };

  const addCustomInterest = () => {
    const interest = customInterest.trim().slice(0, 40);
    if (!interest) return;
    if (!interests.some((i) => i.toLowerCase() === interest.toLowerCase())) {
      toggleInterest(interest);
    }
    setCustomInterest("");
  };

  const handleShowInDirectory = async (show: boolean) => {
    if (!me) return;
    // Flip it right away; put it back if the server refuses.
    const previous = me;
    setMe({ ...me, member: { ...me.member, hidden_by_self: !show } });
    setTogglingHidden(true);
    const res = await setMyDirectoryHidden(!show);
    setTogglingHidden(false);
    if (res.status !== 200 || !res.data) {
      setMe(previous);
      errorAlert(res);
      return;
    }
    setMe(res.data);
    replaceMember(res.data.member);
    toast.success(
      show
        ? "You're back in the directory"
        : "You're hidden from the directory",
    );
  };

  const onSubmit = handleSubmit(async ({ linkedin, ...v }) => {
    const res = await saveMyDirectoryProfile({
      ...v,
      contacts: linkedin
        ? [{ type: "linkedin", label: "", value: linkedin }, ...v.contacts]
        : v.contacts,
      skills: v.skills.filter(Boolean),
      discord_username: me?.discord_locked ? undefined : v.discord_username,
    });
    if (res.status !== 200 || !res.data) {
      errorAlert(res);
      return;
    }
    replaceMember(res.data.member);
    toast.success("Your card is saved");
    navigate(base);
  });

  if (!me) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-5 pt-4 md:max-w-5xl md:px-8 md:pt-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  const preview: DirectoryMember = {
    ...me.member,
    display_name: values.display_name?.trim() || null,
    pronouns: values.pronouns?.trim() || null,
    title: values.title?.trim() || null,
    pace: values.pace ?? null,
    photo_url: photoUrl,
    photo_thumb_url: photoUrl,
  };
  const hiddenBySelf = me.member.hidden_by_self;
  const pronounIsPreset = PRONOUN_PRESETS.includes(values.pronouns ?? "");

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 px-5 pt-4 pb-8 md:max-w-5xl md:flex-row md:items-start md:gap-2 md:px-8 md:pt-6">
      <button
        type="button"
        onClick={() => navigate(base)}
        aria-label="Back to the directory"
        className="-ml-3 hidden size-9 shrink-0 items-center justify-center rounded-full text-ink transition-transform hover:-translate-x-1 md:flex 2xl:-ml-10"
      >
        <IconChevronLeft className="size-5" strokeWidth={1.75} />
      </button>

      <div className="min-w-0 flex-1">
        <h1 className="pr-12 text-2xl font-light tracking-tight text-ink md:pr-0">
          Your directory card
        </h1>
        {/* Phones close like settings and notifications, pinned so it stays
            in reach while the form scrolls under it; desktop keeps the chevron.
            The outline keeps it visible over the surface-coloured cards, and
            the portal lifts it out of the page-enter wrapper's stacking
            context so it sits above open dropdowns (z-50). */}
        {createPortal(
          <button
            type="button"
            onClick={() => navigate(base)}
            aria-label="Close"
            className="fixed top-[calc(1rem+env(safe-area-inset-top))] right-5 z-[60] flex size-10 items-center justify-center rounded-full border border-ink/15 bg-surface/30 text-ink backdrop-blur-md transition-colors outline-none hover:bg-surface-2/45 focus-visible:ring-2 focus-visible:ring-ink/40 md:hidden"
          >
            <IconX className="size-4.5" strokeWidth={1.75} />
          </button>,
          document.body,
        )}
        {me.hidden && (
          <p className="mt-3 rounded-lg border border-ink/10 bg-surface px-4 py-3 text-sm font-light text-ink/75">
            An organizer has hidden your card from the directory. Reach out to
            the organizers if you think that&apos;s a mistake.
          </p>
        )}

        <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem] md:items-start">
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <Section title="Headshot & name">
              <ProfilePhotoEditor fallback={memberInitials(preview)}>
                <p className="mt-2 text-xs font-light text-ink/55">
                  Same photo as your profile. You need one to connect.
                </p>
              </ProfilePhotoEditor>
              <div className="space-y-3 pt-4">
                <label
                  htmlFor="display_name"
                  className="block text-sm text-ink/85"
                >
                  Display name *
                </label>
                <Input
                  className={INPUT_CLASS}
                  id="display_name"
                  maxLength={40}
                  {...register("display_name")}
                />
                <FieldError message={errors.display_name?.message} />
              </div>
              {!hacker && (
                <div className="space-y-3">
                  <label htmlFor="title" className="block text-sm text-ink/85">
                    Title
                  </label>
                  <Input
                    className={INPUT_CLASS}
                    id="title"
                    placeholder="e.g. Logistics lead, Recruiter"
                    maxLength={60}
                    {...register("title")}
                  />
                  <FieldError message={errors.title?.message} />
                </div>
              )}
              <div className="space-y-3">
                <p className="text-sm text-ink/85">Pronouns</p>
                <div className="flex flex-wrap gap-2">
                  {PRONOUN_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={values.pronouns === p}
                      onClick={() =>
                        setValue("pronouns", values.pronouns === p ? "" : p, {
                          shouldDirty: true,
                        })
                      }
                      className={chipClass(values.pronouns === p)}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <Input
                  className={INPUT_CLASS}
                  aria-label="Custom pronouns"
                  placeholder="Or write your own"
                  maxLength={30}
                  value={pronounIsPreset ? "" : (values.pronouns ?? "")}
                  onChange={(e) =>
                    setValue("pronouns", e.target.value, { shouldDirty: true })
                  }
                />
              </div>
            </Section>

            <Section
              title="Icebreaker"
              hint="Pick a question and answer it for others."
            >
              <FormDropdown
                aria-label="Icebreaker question"
                value={values.icebreaker_question ?? ""}
                options={Object.entries(ICEBREAKER_QUESTIONS).map(
                  ([value, label]) => ({ value, label }),
                )}
                onChange={(q) =>
                  setValue("icebreaker_question", q, { shouldDirty: true })
                }
                placeholder="Choose a question"
              />
              <FieldError message={errors.icebreaker_question?.message} />
              <Textarea
                className={TEXTAREA_CLASS}
                aria-label="Your answer"
                placeholder="Your answer"
                rows={3}
                maxLength={280}
                {...register("icebreaker_answer")}
              />
              <FieldError message={errors.icebreaker_answer?.message} />
            </Section>

            <Section title="Your 3 strongest skills">
              {Array.from({ length: MAX_SKILLS }, (_, i) => (
                <Input
                  className={INPUT_CLASS}
                  key={i}
                  aria-label={`Skill ${i + 1}`}
                  placeholder={
                    ["e.g. Machine Learning", "e.g. Hardware", "e.g. Napping"][
                      i
                    ]
                  }
                  maxLength={40}
                  {...register(`skills.${i}`)}
                />
              ))}
            </Section>

            <Section
              title="Interests"
              hint={`Pick up to ${MAX_INTERESTS}. ${interests.length}/${MAX_INTERESTS} chosen.`}
            >
              <div className="flex flex-wrap gap-2">
                {[...PRESET_INTERESTS, ...customInterests].map((i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={interests.includes(i)}
                    onClick={() => toggleInterest(i)}
                    className={chipClass(interests.includes(i))}
                  >
                    {i}
                    {customInterests.includes(i) && (
                      <IconX className="size-3.5" aria-label="Remove" />
                    )}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  className={INPUT_CLASS}
                  aria-label="Add your own interest"
                  placeholder="Add your own"
                  maxLength={40}
                  value={customInterest}
                  onChange={(e) => setCustomInterest(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomInterest();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 border-ink/15 bg-transparent px-5"
                  disabled={
                    !customInterest.trim() || interests.length >= MAX_INTERESTS
                  }
                  onClick={addCustomInterest}
                >
                  Add
                </Button>
              </div>
              <FieldError message={errors.interests?.message} />
            </Section>

            {hacker && (
              <>
                <Section
                  title="How many teammates are you still looking for?"
                  hint="Teams of up to 4 hackers are permitted."
                >
                  <FormDropdown
                    aria-label="Teammates you're looking for"
                    value={
                      values.teammates_wanted == null
                        ? ""
                        : String(values.teammates_wanted)
                    }
                    options={TEAMMATE_OPTIONS}
                    onChange={(n) =>
                      setValue("teammates_wanted", Number(n), {
                        shouldDirty: true,
                      })
                    }
                    placeholder="Choose a number"
                  />
                </Section>

                <Section
                  title="Weekend pace"
                  hint="How hard are you planning to go?"
                >
                  <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
                    {PACE_LEVELS.map((p) => {
                      const selected = values.pace === p.value;
                      return (
                        <button
                          key={p.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() =>
                            setValue("pace", selected ? null : p.value, {
                              shouldDirty: true,
                            })
                          }
                          className={cn(
                            "flex min-h-14 items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors",
                            selected
                              ? "border-transparent bg-tide text-white hover:bg-tide-hover"
                              : "border-ink/10 text-ink hover:bg-surface-2",
                          )}
                        >
                          <p.icon
                            className="size-5 shrink-0"
                            strokeWidth={1.5}
                          />
                          <span>
                            <span className="block text-sm">{p.label}</span>
                            <span
                              className={cn(
                                "block text-xs font-light",
                                selected ? "text-white/80" : "text-ink/55",
                              )}
                            >
                              {p.hint}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Section>
              </>
            )}

            <Section
              title="How to reach you"
              hint={
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <IconLock className="size-4" strokeWidth={2} aria-hidden />
                  Only shared to connections
                </span>
              }
            >
              {me.discord_locked ? (
                <div className="flex min-h-11 items-center gap-3 rounded-lg border border-ink/10 px-4 py-2">
                  <IconBrandDiscord
                    className="size-5 shrink-0 text-ink"
                    strokeWidth={1.5}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-ink/55">
                      Discord, from your RSVP
                    </span>
                    <span className="block truncate text-sm text-ink">
                      {me.member.discord}
                    </span>
                  </span>
                  <IconLock
                    className="size-4 text-ink/55"
                    strokeWidth={1.5}
                    aria-label="Can't be changed"
                  />
                </div>
              ) : (
                <>
                  {sponsor && (
                    <div className="space-y-3">
                      <label
                        htmlFor="linkedin"
                        className="block text-sm text-ink/85"
                      >
                        LinkedIn
                      </label>
                      <Input
                        className={INPUT_CLASS}
                        id="linkedin"
                        placeholder="linkedin.com/in/you"
                        maxLength={200}
                        {...register("linkedin")}
                      />
                      <FieldError message={errors.linkedin?.message} />
                    </div>
                  )}
                  <div className="space-y-3">
                    <label
                      htmlFor="discord_username"
                      className="block text-sm text-ink/85"
                    >
                      Discord username{sponsor && " (optional)"}
                    </label>
                    <Input
                      className={INPUT_CLASS}
                      id="discord_username"
                      maxLength={40}
                      {...register("discord_username")}
                    />
                  </div>
                </>
              )}

              {contacts.fields.map((field, i) => {
                const type = values.contacts?.[i]?.type ?? field.type;
                const typeInfo = CONTACT_TYPES.find((c) => c.value === type);
                return (
                  <div key={field.id} className="space-y-1.5">
                    <div className="flex gap-2">
                      <FormDropdown
                        aria-label="Contact type"
                        className="w-32 shrink-0"
                        value={type}
                        options={CONTACT_TYPES.map(({ value, label }) => ({
                          value,
                          label,
                        }))}
                        onChange={(t) =>
                          setValue(`contacts.${i}.type`, t as typeof type, {
                            shouldDirty: true,
                          })
                        }
                        placeholder="Type"
                      />
                      {type === "other" && (
                        <Input
                          aria-label="Label"
                          placeholder="Label"
                          maxLength={30}
                          className={cn(INPUT_CLASS, "w-28 shrink-0")}
                          {...register(`contacts.${i}.label`)}
                        />
                      )}
                      <Input
                        className={INPUT_CLASS}
                        aria-label={typeInfo?.label ?? "Contact"}
                        placeholder={typeInfo?.placeholder}
                        maxLength={200}
                        {...register(`contacts.${i}.value`)}
                      />
                      <button
                        type="button"
                        onClick={() => contacts.remove(i)}
                        aria-label="Remove"
                        className="flex size-9 shrink-0 items-center justify-center self-center rounded-full text-ink/65 hover:text-ink"
                      >
                        <IconX className="size-4" />
                      </button>
                    </div>
                    <FieldError
                      message={
                        errors.contacts?.[i]?.label?.message ??
                        errors.contacts?.[i]?.value?.message
                      }
                    />
                  </div>
                );
              })}
              {/* A sponsor's LinkedIn field takes one of the contact slots. */}
              {contacts.fields.length < MAX_CONTACTS - (sponsor ? 1 : 0) && (
                <button
                  type="button"
                  onClick={() =>
                    contacts.append({ type: "phone", label: "", value: "" })
                  }
                  className="flex min-h-11 items-center gap-2 text-sm font-light text-ink/65 hover:text-ink"
                >
                  <IconPlus className="size-4" />
                  Add a way to reach you
                </button>
              )}
            </Section>

            {/* Sticks to the bottom so saving is always in reach; on phones it
              rides just above the floating tab bar (4rem tall at the bottom
              offset HackerLayout gives it). */}
            <Button
              type="submit"
              loading={isSubmitting}
              className="sticky bottom-6 z-20 h-12 w-full rounded-full bg-tide text-sm font-normal text-white shadow-lg shadow-black/30 hover:bg-tide-hover max-md:bottom-[calc(max(1.25rem,calc(0.5rem+env(safe-area-inset-bottom)))+4.75rem)]"
            >
              Save my card
            </Button>
          </form>

          <aside className="order-first mx-auto w-full max-w-60 md:sticky md:top-6 md:order-none">
            <p className="mb-3 text-xs font-light text-ink/55">Preview</p>
            <Polaroid member={preview} faded={hiddenBySelf || me.hidden} />

            {/* Saved the moment it's flipped, apart from the rest of the card. */}
            <div className="mt-5 flex items-start justify-between gap-3">
              <div>
                <label
                  htmlFor="show_in_directory"
                  className="block text-sm font-normal text-ink"
                >
                  Show me in the directory
                </label>
                <p className="mt-1 text-xs font-light text-ink/65">
                  {me.hidden
                    ? "An organizer has hidden your card, so this is turned off."
                    : hiddenBySelf
                      ? "You're hidden. Nobody can find you or send you requests, and you can't send any. You can still browse."
                      : me.member.display_name
                        ? "Others can find your card and send you requests."
                        : "You'll show up once you save your card with a display name."}
                </p>
              </div>
              <Switch
                id="show_in_directory"
                // An organizer's hide wins, so the switch can't undo it.
                checked={!hiddenBySelf && !me.hidden}
                disabled={togglingHidden || me.hidden}
                // Hiding cuts off new connections, so it asks first.
                onCheckedChange={(on) =>
                  on
                    ? void handleShowInDirectory(true)
                    : setConfirmingHide(true)
                }
              />
            </div>
            <AlertDialog open={confirmingHide} onOpenChange={setConfirmingHide}>
              <AlertDialogContent className="rounded-xl border-ink/10">
                <AlertDialogHeader>
                  <AlertDialogTitle className="font-light tracking-tight text-ink">
                    Hide your card?
                  </AlertDialogTitle>
                  <AlertDialogDescription className="font-light text-ink/65">
                    Nobody will be able to find you or send you requests, and
                    you won&apos;t be able to connect with new people until you
                    show your card again.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-3">
                  <AlertDialogCancel className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5">
                    Stay visible
                  </AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => void handleShowInDirectory(false)}
                    className="h-11 rounded-full bg-tide px-6 font-normal text-white hover:bg-tide-hover"
                  >
                    Hide my card
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </aside>
        </div>
      </div>
    </div>
  );
}
