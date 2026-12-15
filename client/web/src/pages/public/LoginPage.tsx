import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowUpRight,
  IconMail,
} from "@tabler/icons-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { createCode } from "supertokens-auth-react/recipe/passwordless";
import { useSessionContext } from "supertokens-auth-react/recipe/session";
import { redirectToThirdPartyLogin } from "supertokens-auth-react/recipe/thirdparty";

import googleIcon from "@/assets/google_icon.webp";
import wordmark from "@/assets/zero-day-wordmark.webp";
import { HarpMark } from "@/components/HarpMark";
import { SkyBackdrop } from "@/components/SkyBackdrop";
import { Button } from "@/components/ui/button";
import {
  DEMO_HOME,
  demoLogin,
  type DemoRole,
  useDemoConfig,
} from "@/shared/demo";
import { checkEmailAuthMethod } from "@/shared/lib/api";
import { captureReferral, REFERRAL_PARAM } from "@/shared/lib/referral";
import { ZERODAY_URL } from "@/shared/lib/zeroday";

import { fetchLegalConfig } from "./api";
import type { LegalConfig } from "./types";

const HARP_WORDS = ["Hackathon", "Administration", "Resources", "Platform"];

type LoginState = "email" | "sending" | "sent" | "error";

// The marketing site's chamfer: top-left and bottom-right corners cut, in px so
// the corners stay square at any width. A clip-path also clips focus rings, so
// buttons draw focus as an inset shadow instead.
const NOTCH =
  "polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px)";
const NOTCH_SM =
  "polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)";
const NOTCH_LG =
  "polygon(20px 0, 100% 0, 100% calc(100% - 20px), calc(100% - 20px) 100%, 0 100%, 0 20px)";

const BUTTON =
  "h-14 w-full rounded-none text-[13px] font-medium tracking-[0.1em] uppercase focus-visible:ring-0 focus-visible:shadow-[inset_0_0_0_2px_#fff]";

const LEGAL_LINK = "login-sweep-link text-white/55";

// The night sky from zeroday.hackutd.co (SkyBackdrop) behind a single card.
// The moon sits on the left, so from `lg` the card moves right to leave the
// moon and the brightest clouds in view.
function ZeroDayShell({ children }: { children: ReactNode }) {
  return (
    <main className="zero-cursor font-satoshi relative isolate flex min-h-svh flex-col items-center justify-center overflow-hidden bg-black px-5 pt-20 pb-12 text-white sm:px-8 lg:items-end lg:px-[9%]">
      <SkyBackdrop />

      <a
        href={ZERODAY_URL}
        aria-label="Back to HackUTD Zero Day"
        className="group absolute top-6 left-5 flex size-11 items-center justify-center bg-white/15 text-white backdrop-blur-md transition-colors hover:bg-white/25 focus-visible:shadow-[inset_0_0_0_2px_#fff] focus-visible:outline-none sm:left-8 lg:left-[9%]"
        style={{ clipPath: NOTCH_SM }}
      >
        <IconArrowLeft
          aria-hidden
          strokeWidth={2.5}
          className="size-5 transition-transform group-hover:-translate-x-0.5"
        />
      </a>

      <div className="flex w-full max-w-[660px] flex-col items-center gap-6">
        <img
          src={wordmark}
          alt="HackUTD's Zero Day"
          className="w-[min(80%,360px)]"
        />

        <div
          className="login-glow w-full"
          style={{ "--notch": NOTCH_LG } as CSSProperties}
        >
          <div className="login-glow-card relative isolate flex flex-col justify-center overflow-hidden px-7 py-10 sm:px-14 sm:py-16 lg:min-h-[min(640px,70svh)]">
            {children}
          </div>
        </div>

        <a
          href="https://github.com/hackutd/harp"
          target="_blank"
          rel="noreferrer"
          className="login-harp-link inline-flex items-center gap-1.5 text-[12px] tracking-[0.12em] text-white/70 uppercase hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        >
          Powered by HARP
          <IconArrowUpRight aria-hidden className="size-3" />
        </a>
      </div>
    </main>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-[11px] tracking-[0.18em] text-ice uppercase sm:text-[12px]">
      {children}
    </p>
  );
}

// Hypik has no digits or punctuation, so headings passed here must be letters
// and spaces only. It runs about 10px wide per px of size in caps, so the size
// tracks the viewport to keep "Enter Zero Day" on one line inside the card.
function Heading({ children }: { children: ReactNode }) {
  return (
    <h1 className="font-hypik mt-3 text-[clamp(1.5rem,7vw,3.25rem)] leading-none tracking-[-0.02em] text-white uppercase">
      {children}
    </h1>
  );
}

export default function Login() {
  const session = useSessionContext();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<LoginState>("email");
  const [error, setError] = useState("");
  const [legal, setLegal] = useState<LegalConfig | null>(null);
  const demo = useDemoConfig();
  const [demoPending, setDemoPending] = useState<DemoRole | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const referralCode = searchParams.get(REFERRAL_PARAM);
  const isSignedOut = !session.loading && !session.doesSessionExist;

  // Save an influencer referral (/?s=<code>) for the sign-in request, then drop it
  // from the address bar so a refresh doesn't count a second visit. Someone
  // already signed in is redirected instead: they can't be a new signup, and
  // rewriting the URL here would race the redirect.
  useEffect(() => {
    if (referralCode === null || !isSignedOut) return;
    captureReferral(referralCode);
    setSearchParams(
      (params) => {
        params.delete(REFERRAL_PARAM);
        return params;
      },
      { replace: true },
    );
  }, [referralCode, isSignedOut, setSearchParams]);

  // Must run before the redirect below — hooks cannot sit after an early return.
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const res = await fetchLegalConfig(controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setLegal(res.data);
      }
      // Deliberately silent: an operator that has published no policies should
      // not greet every visitor with an error toast on the sign-in screen.
    }
    load();
    return () => controller.abort();
  }, []);

  // Redirect if already logged in
  if (!session.loading && session.doesSessionExist) {
    return <Navigate to="/app" replace />;
  }

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("sending");
    setError("");

    // Check if email exists with different auth method
    const checkRes = await checkEmailAuthMethod(email);
    if (checkRes.status === 200 && checkRes.data?.exists) {
      if (checkRes.data.auth_method === "google") {
        setState("error");
        setError(
          "This email is registered with Google. Please use the Google sign-in option instead.",
        );
        return;
      }
    }

    try {
      const response = await createCode({ email });

      if (response.status === "OK") {
        setState("sent");
      } else {
        setState("error");
        setError("Failed to send magic link. Please try again.");
      }
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : "An error occurred");
    }
  };

  // No pre-check against the typed email: it need not match the Google account
  // the user picks. The backend rejects a mismatch using Google's own email.
  const handleGoogleLogin = async () => {
    try {
      await redirectToThirdPartyLogin({ thirdPartyId: "google" });
    } catch (err) {
      setState("error");
      setError(
        err instanceof Error ? err.message : "Failed to initiate Google login",
      );
    }
  };

  const handleReset = () => {
    setState("email");
    setError("");
  };

  const handleDemoLogin = async (role: DemoRole) => {
    setDemoPending(role);
    setError("");
    const res = await demoLogin(role);
    if (res.status !== 200) {
      setDemoPending(null);
      setState("error");
      setError(res.error ?? "Could not start the demo. Please try again.");
      return;
    }
    // A full load so the SuperTokens session context picks up the new session.
    window.location.assign(DEMO_HOME[role]);
  };

  // Until /demo answers we don't know which sign-in to draw; a black frame
  // keeps the demo from flashing the Zero Day form first.
  if (!demo) {
    return <main aria-busy className="min-h-svh bg-black" />;
  }

  // The demo's sign-in: magic links are never delivered there, so the email
  // form is replaced by the two seeded accounts.
  if (demo.enabled) {
    return (
      <main className="font-satoshi flex min-h-svh items-center justify-center bg-black px-5 py-12 text-white">
        <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#0d0d0d] p-6">
          <div className="flex items-center justify-center gap-3 py-4">
            <HarpMark className="size-12 bg-white" />
            <p
              aria-label="Harp: Hackathon Administration and Resources Platform"
              className="text-xs leading-[1.35] text-white/55"
            >
              {HARP_WORDS.map((word) => (
                <span key={word} aria-hidden className="block">
                  <b className="font-bold text-white">{word[0]}</b>
                  {word.slice(1)}
                </span>
              ))}
            </p>
          </div>

          <h1 className="mt-6 text-base font-semibold">Try the live demo</h1>
          <p className="mt-1 text-sm leading-[1.6] text-white/55">
            Pick a side. You can switch at any time, and everything you change
            is wiped on the next reset.
          </p>

          {state === "error" && error && (
            <p role="alert" className="mt-4 text-sm text-red-300">
              {error}
            </p>
          )}

          <Button
            type="button"
            className="mt-6 h-10 w-full rounded-full bg-white text-sm font-medium text-black hover:bg-white/90"
            disabled={demoPending !== null}
            loading={demoPending === "hacker"}
            onClick={() => void handleDemoLogin("hacker")}
          >
            Enter as hacker
          </Button>
          <Button
            type="button"
            className="mt-3 h-10 w-full rounded-full border border-white/15 bg-transparent text-sm font-medium text-white hover:bg-white/10"
            disabled={demoPending !== null}
            loading={demoPending === "super_admin"}
            onClick={() => void handleDemoLogin("super_admin")}
          >
            Enter as super admin
          </Button>
        </div>
      </main>
    );
  }

  // Email sent confirmation screen
  if (state === "sent") {
    return (
      <ZeroDayShell>
        <IconMail aria-hidden className="size-6 text-ice" />
        <div className="mt-6">
          <Eyebrow>Link dispatched</Eyebrow>
          <Heading>Check your inbox</Heading>
          <p className="mt-4 text-[15px] leading-[1.7] text-white/55">
            We sent a secure sign-in link to{" "}
            <span className="font-medium break-all text-white">{email}</span>.
            Open it within 15 minutes to enter the hacker portal.
          </p>
        </div>

        <Button
          type="button"
          className={`${BUTTON} mt-8 bg-white/10 text-white hover:bg-white/20`}
          style={{ clipPath: NOTCH }}
          onClick={handleReset}
        >
          Use a different email
        </Button>
      </ZeroDayShell>
    );
  }

  // Email input form
  return (
    <ZeroDayShell>
      <Eyebrow>Hacker access</Eyebrow>
      <Heading>
        Enter Zero <span className="text-ice">Day</span>
      </Heading>
      <p className="mt-4 text-[15px] leading-[1.7] text-white/55">
        Sign in or create your hacker account with a secure magic link.
      </p>

      {state === "error" && error && (
        <p
          role="alert"
          className="mt-6 border-l-2 border-red-400 bg-red-400/10 px-4 py-3 text-[13px] leading-[1.6] text-red-200"
        >
          {error}
        </p>
      )}

      <form onSubmit={handleEmailSubmit} className="mt-8">
        <label
          htmlFor="email"
          className="block text-[11px] tracking-[0.12em] text-white/55 uppercase"
        >
          Email address
        </label>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          disabled={state === "sending"}
          className="mt-2 block h-14 w-full border-b border-white/15 bg-transparent text-[16px] text-white caret-ice transition-colors placeholder:text-white/40 hover:border-white/30 focus:border-ice focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        <Button
          type="submit"
          className={`${BUTTON} group mt-6 bg-tide text-white hover:bg-tide-hover`}
          style={{ clipPath: NOTCH }}
          disabled={!email}
          loading={state === "sending"}
        >
          {state === "sending" ? "Sending magic link..." : "Send magic link"}
          {state !== "sending" && (
            <IconArrowRight
              aria-hidden
              className="size-4 transition-transform group-hover:translate-x-0.5"
            />
          )}
        </Button>
      </form>

      {/* TODO: UI preview. The Google option is always shown for now. Before
          shipping, restore the `isGoogleAuthEnabled` gate from
          "@/shared/auth" (set by VITE_GOOGLE_AUTH_ENABLED=true in
          client/web/.env), or the button errors on click wherever Google
          sign-in is not configured. */}
      <div className="my-5 flex items-center gap-4 text-[11px] tracking-[0.12em] text-white/40 uppercase">
        <span className="h-px flex-1 bg-white/10" />
        alternate route
        <span className="h-px flex-1 bg-white/10" />
      </div>
      <Button
        type="button"
        className={`${BUTTON} bg-white/10 text-white hover:bg-white/20`}
        style={{ clipPath: NOTCH }}
        onClick={handleGoogleLogin}
      >
        <img src={googleIcon} alt="" className="size-4" />
        Continue with Google
      </Button>

      {/* TODO: UI preview. The legal line is always shown for now, with dead
          links until the Terms and Privacy Policy URLs are saved in the super
          admin settings. Before shipping, restore the gate that hides it (and
          each link) when no URL is configured. */}
      <p className="mt-8 text-[12px] leading-[1.6] text-white/40">
        By continuing, you agree to our{" "}
        <a
          href={legal?.terms_url || "#"}
          target="_blank"
          rel="noreferrer"
          className={LEGAL_LINK}
        >
          Terms of Service
        </a>{" "}
        and{" "}
        <a
          href={legal?.privacy_policy_url || "#"}
          target="_blank"
          rel="noreferrer"
          className={LEGAL_LINK}
        >
          Privacy Policy
        </a>
        .
      </p>
    </ZeroDayShell>
  );
}
