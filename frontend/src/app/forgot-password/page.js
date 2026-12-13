// frontend/src/app/forgot-password/page.js
"use client";

import React, { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { useForgotPassword } from "@/utils/hooks/useAuth";
import AuthShell, { AuthAlert, BackToLogin, PrimaryButton, SecondaryButton } from "@/components/auth/authShell";
import AuthField from "@/components/auth/authField";
import { SUCCESS, resolveError } from "@/utils/messages";

const COOLDOWN_SECONDS = 30;

const COPY = {
  form: {
    title: "Lost your",
    accent: "password?",
    subtitle: "It happens. Tell us your email and we'll send a way back in.",
  },
  sent: { title: "Check your", accent: "inbox.", subtitle: SUCCESS.RESET_REQUESTED },
};

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const { mutate: requestReset, isPending } = useForgotPassword();

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const send = (address) => {
    setError("");
    requestReset(address, {
      onSuccess: () => {
        setSentTo(address);
        setCooldown(COOLDOWN_SECONDS);
      },
      onError: (failure) => setError(resolveError(failure).message),
    });
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const value = email.trim();
    if (!value) {
      setError("Add your email address to continue.");
      return;
    }
    send(value);
  };

  if (sentTo) {
    return (
      <AuthShell {...COPY.sent} footer={<BackToLogin />}>
        <p className="mb-6 text-center text-sm text-gray-500">
          You asked about <span className="break-all font-medium text-gray-700">{sentTo}</span>
        </p>
        {error ? (
          <div className="mb-4">
            <AuthAlert>{error}</AuthAlert>
          </div>
        ) : null}
        <SecondaryButton onClick={() => send(sentTo)} disabled={cooldown > 0 || isPending}>
          {cooldown > 0 ? `Send another link (${cooldown}s)` : "Send another link"}
        </SecondaryButton>
        <p className="mt-4 text-center text-xs text-gray-400">Nothing yet? Check your spam folder.</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell {...COPY.form} footer={<BackToLogin />}>
      <form onSubmit={handleSubmit} noValidate>
        <AuthField
          id="email"
          label="Email address"
          icon={Mail}
          type="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            setError("");
          }}
          autoComplete="email"
          autoFocus
          disabled={isPending}
          placeholder="you@example.com"
        />
        {error ? (
          <div className="mb-5">
            <AuthAlert>{error}</AuthAlert>
          </div>
        ) : null}
        <PrimaryButton loading={isPending} loadingText="Sending...">
          Send me a link
        </PrimaryButton>
      </form>
    </AuthShell>
  );
}
