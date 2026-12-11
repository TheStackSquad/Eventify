// frontend/src/components/account/resetPasswordForm.js
//
// The page behind the link in the reset email: /reset-password#token=...
// The token travels in the URL fragment, which browsers never send to a server, so it cannot reach a log. It is read once,
// removed from the address bar at once and kept in memory only. It is never stored, logged or shown.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle, Lock, RefreshCw, ShieldAlert } from "lucide-react";
import AuthShell, {
  AuthAlert,
  BackToLogin,
  LinkButton,
  PrimaryButton,
  Spinner,
} from "@/components/auth/authShell";
import AuthField from "@/components/auth/authField";
import PasswordChecklist from "@/components/auth/passwordChecklist";
import { useResetPassword, useVerifyResetToken } from "@/utils/hooks/useAuth";
import { SUCCESS, resolveError } from "@/utils/messages";
import { getPasswordStrength } from "@/utils/validate/signupValidation";
import { passwordChecks, passwordProblemMessage } from "@/utils/validate/passwordRules";

const TOKEN_SHAPE = /^[0-9a-f]{64}$/i;
const POLICY_CODES = ["PASSWORD_TOO_SHORT", "PASSWORD_TOO_LONG", "PASSWORD_TOO_COMMON"];
const REDIRECT_MS = 4000;
const LOGIN_PATH = "/account/auth/login";
const FORGOT_PATH = "/forgot-password";

const COPY = {
  checking: { title: "Checking", accent: "your link." },
  missing: {
    title: "This link is",
    accent: "incomplete.",
    subtitle: "Open the link from your email again, or ask for a fresh one.",
  },
  invalid: { title: "This link has", accent: "run its course.", subtitle: "Ask for a fresh one and you're back in." },
  unavailable: {
    title: "We couldn't",
    accent: "check that link.",
    subtitle: "It's probably still good. Give it another try.",
  },
  ready: { title: "Choose a new", accent: "password.", subtitle: "Make it one only you would think of." },
  done: { title: "You're all", accent: "set.", subtitle: SUCCESS.RESET_DONE },
};

const STRENGTH_BAR = {
  gray: "bg-gray-300",
  red: "bg-red-500",
  orange: "bg-orange-500",
  yellow: "bg-yellow-500",
  green: "bg-green-500",
};

function StrengthMeter({ password }) {
  if (!password) return null;
  const strength = getPasswordStrength(password);
  const bar = STRENGTH_BAR[strength.color] || STRENGTH_BAR.gray;
  return (
    <div className="mb-4 -mt-2" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((step) => (
          <span key={step} className={`h-1.5 flex-1 rounded-full ${step <= strength.level ? bar : "bg-gray-200"}`} />
        ))}
      </div>
      <p className="mt-1.5 text-xs text-gray-500">Strength: {strength.label}</p>
    </div>
  );
}

export default function ResetPasswordForm() {
  const router = useRouter();
  const { mutate: verifyToken } = useVerifyResetToken();
  const { mutate: resetPassword, isPending } = useResetPassword();

  const tokenRef = useRef(null);
  const [phase, setPhase] = useState("reading");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [formError, setFormError] = useState("");

  const runVerify = useCallback(() => {
    setPhase("verifying");
    verifyToken(tokenRef.current, {
      onSuccess: () => setPhase("ready"),
      onError: (error) => {
        const resolved = resolveError(error);
        setPhase(resolved.status === 401 || resolved.code === "RESET_LINK_INVALID" ? "invalid" : "unavailable");
      },
    });
  }, [verifyToken]);

  useEffect(() => {
    if (tokenRef.current === null) {
      const raw = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token") || "";
      tokenRef.current = raw;
      if (window.location.hash) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      }
    }
    if (!tokenRef.current) {
      setPhase("missing");
      return;
    }
    if (!TOKEN_SHAPE.test(tokenRef.current)) {
      setPhase("invalid");
      return;
    }
    runVerify();
  }, [runVerify]);

  useEffect(() => {
    if (phase !== "done") return undefined;
    const timer = setTimeout(() => router.push(LOGIN_PATH), REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [phase, router]);

  const checks = passwordChecks(password, confirm);
  const canSubmit = checks.every((check) => check.met);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (isPending) return;
    setFormError("");
    setFieldError("");

    const problem = passwordProblemMessage(password);
    if (problem) {
      setFieldError(problem);
      return;
    }
    if (password !== confirm) {
      setFieldError("Those passwords don't match. Check them and try again.");
      return;
    }

    resetPassword(
      { token: tokenRef.current, newPassword: password },
      {
        onSuccess: () => {
          tokenRef.current = "";
          setPassword("");
          setConfirm("");
          setPhase("done");
        },
        onError: (error) => {
          const resolved = resolveError(error);
          if (resolved.code === "RESET_LINK_INVALID") {
            setPhase("invalid");
            return;
          }
          if (POLICY_CODES.includes(resolved.code)) {
            setFieldError(resolved.message);
            return;
          }
          setFormError(resolved.message);
        },
      },
    );
  };

  if (phase === "reading" || phase === "verifying") {
    return (
      <AuthShell {...COPY.checking}>
        <div className="flex justify-center py-6 text-red-600" role="status">
          <Spinner className="h-8 w-8" />
          <span className="sr-only">Checking your link</span>
        </div>
      </AuthShell>
    );
  }

  if (phase === "missing" || phase === "invalid") {
    return (
      <AuthShell {...(phase === "missing" ? COPY.missing : COPY.invalid)} footer={<BackToLogin />}>
        <div className="mb-6 flex justify-center text-red-500">
          <ShieldAlert className="h-10 w-10" aria-hidden="true" />
        </div>
        <LinkButton href={FORGOT_PATH}>Send me a new link</LinkButton>
      </AuthShell>
    );
  }

  if (phase === "unavailable") {
    return (
      <AuthShell {...COPY.unavailable} footer={<BackToLogin />}>
        <PrimaryButton type="button" onClick={runVerify}>
          <RefreshCw className="h-5 w-5" aria-hidden="true" />
          Try again
        </PrimaryButton>
      </AuthShell>
    );
  }

  if (phase === "done") {
    return (
      <AuthShell {...COPY.done}>
        <div className="mb-6 flex justify-center text-green-500">
          <CheckCircle className="h-12 w-12" aria-hidden="true" />
        </div>
        <LinkButton href={LOGIN_PATH}>Log in</LinkButton>
        <p className="mt-4 text-center text-xs text-gray-400" role="status">
          Taking you to login in a moment.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell {...COPY.ready} footer={<BackToLogin />}>
      <form onSubmit={handleSubmit} noValidate>
        {formError ? (
          <div className="mb-5">
            <AuthAlert>{formError}</AuthAlert>
          </div>
        ) : null}

        <AuthField
          id="new-password"
          label="New password"
          icon={Lock}
          isPassword
          value={password}
          onChange={(value) => {
            setPassword(value);
            setFieldError("");
          }}
          autoComplete="new-password"
          autoFocus
          disabled={isPending}
          error={fieldError}
        />
        <StrengthMeter password={password} />
        <AuthField
          id="confirm-password"
          label="Confirm new password"
          icon={Lock}
          isPassword
          value={confirm}
          onChange={(value) => {
            setConfirm(value);
            setFieldError("");
          }}
          autoComplete="new-password"
          disabled={isPending}
        />

        <PasswordChecklist items={checks} />

        <div className="mt-6">
          <PrimaryButton loading={isPending} loadingText="Updating..." disabled={!canSubmit}>
            Update password
          </PrimaryButton>
        </div>
      </form>
    </AuthShell>
  );
}
