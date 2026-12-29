"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { loginUser } from "@/lib/authClient";
import { SignInLockNotice, useSignInLock } from "@/components/auth/SignInLock";
import { useAuth } from "@/components/auth/AuthProvider";
import { resolvePostLoginPath } from "@/lib/accessControl";
import { isFullAccount, type UserRole } from "@/types/user";
import { MIN_PASSWORD_LENGTH } from "@/lib/passwordRules";

function redirectForRole(
  role: string,
  next?: string | null,
  adminTier?: "full" | "marketing-only" | null
) {
  return resolvePostLoginPath(role as UserRole, next, adminTier);
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next");
  const emailFromQuery = searchParams.get("email") || "";
  const { user, ready, refresh } = useAuth();

  const [email, setEmail] = useState(emailFromQuery);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { locked, remainingLabel, startLock } = useSignInLock();
  const [appliedEmailQuery, setAppliedEmailQuery] = useState(emailFromQuery);
  if (emailFromQuery !== appliedEmailQuery) {
    setAppliedEmailQuery(emailFromQuery);
    if (emailFromQuery) setEmail(emailFromQuery);
  }

  const ref = searchParams.get("ref");
  const signupParams = new URLSearchParams({
    ...(email.trim() ? { email: email.trim() } : {}),
    ...(ref?.trim() ? { ref: ref.trim() } : {}),
  });
  const signupHref = signupParams.toString()
    ? `/signup?${signupParams.toString()}`
    : "/signup";

  useEffect(() => {
    if (ready && isFullAccount(user)) {
      router.replace(
        redirectForRole(user!.role, next, user!.adminTier ?? null)
      );
    }
  }, [ready, user, router, next]);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked) return;
    setError(null);

    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }

    setLoading(true);
    const result = await loginUser({ email, password });
    setLoading(false);

    if (result.retryAfterSeconds) {
      startLock(result.retryAfterSeconds);
      return;
    }

    if (result.error || !result.user) {
      setError(result.error || "Login failed");
      return;
    }

    await refresh();
    router.push(
      redirectForRole(
        result.user.role,
        next,
        result.user.adminTier ?? null
      )
    );
  };

  return (
    <AuthLayout
      portalLabel="CLIENT PORTAL"
      tagline={
        <>
          Cleaned in <span style={{ color: "#ffdc39" }}>7 minutes</span>. Booked
          in about the same.
        </>
      }
      subtext="Book collections, track your rugs and reorder past cleans across Gauteng and Cape Town."
    >
      <h1 className="text-page-title text-navy">Welcome back</h1>
      <p className="text-body mt-[9px] text-grey-600">
        Log in with your email and password to manage bookings.
      </p>

      <form
        onSubmit={(e) => void handlePasswordLogin(e)}
        className="mt-[22px]"
      >
        <label className="flex flex-col gap-2">
          <span className="text-eyebrow text-grey-600">EMAIL</span>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error && !locked) setError(null);
            }}
            aria-invalid={Boolean(error)}
            required
          />
        </label>

        <div className="mt-4 mb-2 flex items-center justify-between">
          <label htmlFor="password" className="text-eyebrow text-grey-600">
            PASSWORD
          </label>
          <Link
            href={`/forgot-password${email.trim() ? `?email=${encodeURIComponent(email.trim())}` : ""}`}
            className="text-[12px] font-bold text-green hover:text-navy"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (error && !locked) setError(null);
          }}
          aria-invalid={Boolean(error)}
          required
          minLength={MIN_PASSWORD_LENGTH}
        />

        {locked ? <SignInLockNotice /> : null}
        {!locked && error ? (
          <div
            role="alert"
            className="mt-3.5 rounded-[10px] border-[1.5px] border-[#f2b8b0] bg-[#fdecea] px-3 py-2.5 text-[12.5px] text-[#b3261e]"
          >
            {error}
          </div>
        ) : null}

        <Button
          type="submit"
          className="mt-5 w-full justify-center py-[14px] tabular-nums"
          disabled={loading || locked}
          aria-disabled={loading || locked}
          aria-describedby={locked ? "sign-in-lock" : undefined}
        >
          {locked
            ? `Try again in ${remainingLabel}`
            : loading
              ? "Logging in…"
              : "Log in"}
        </Button>
      </form>

      <div className="my-[22px] flex items-center gap-3">
        <div className="h-px flex-1 bg-[#eceef1]" />
        <span className="text-[12px] text-grey-400">or</span>
        <div className="h-px flex-1 bg-[#eceef1]" />
      </div>

      <p className="text-center text-[13.5px] text-grey-600">
        New to Spark &amp; Clean?{" "}
        <Link
          href={signupHref}
          className="font-extrabold text-green hover:text-navy"
        >
          Create an account
        </Link>
      </p>
      <p className="mt-3 text-center text-[12.5px] text-grey-400">
        Guests can track a booking with the order ID — no account required.
      </p>
    </AuthLayout>
  );
}

export default function ClientLogin() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-grey-600">
          Loading…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
