// frontend/src/components/auth/authShell.js
//
// The shared frame of the account screens (log in, sign up, forgot and reset password): the home page look, red to orange,
// a soft tinted backdrop, one card, the Bandhit name and tagline.

"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle, ShieldCheck } from "lucide-react";
import { APP_NAME, APP_TAGLINE } from "@/utils/messages";

const BUTTON_BASE =
  "inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-semibold transition duration-200";
const PRIMARY_ON =
  "bg-gradient-to-b from-red-600 to-red-700 text-white shadow-lg shadow-red-600/25 hover:from-red-700 hover:to-red-800 active:scale-[0.98]";
const PRIMARY_OFF = "cursor-not-allowed bg-red-300 text-white";
const SECONDARY = "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50";
const ALERT_TONES = {
  error: "bg-red-50 text-red-800 ring-red-200",
  info: "bg-sky-50 text-sky-800 ring-sky-200",
  success: "bg-green-50 text-green-800 ring-green-200",
};

export function Spinner({ className = "h-5 w-5" }) {
  return (
    <svg
      className={`animate-spin ${className}`}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

export function PrimaryButton({
  loading = false,
  loadingText = "",
  disabled = false,
  type = "submit",
  className = "",
  children,
  ...props
}) {
  const off = disabled || loading;
  return (
    <button
      type={type}
      {...props}
      disabled={off}
      aria-busy={loading ? "true" : undefined}
      className={`${BUTTON_BASE} ${off ? PRIMARY_OFF : PRIMARY_ON} ${className}`}
    >
      {loading ? (
        <>
          <Spinner />
          <span>{loadingText}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function SecondaryButton({ type = "button", className = "", children, ...props }) {
  return (
    <button
      type={type}
      {...props}
      className={`${BUTTON_BASE} ${SECONDARY} disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = "primary", children }) {
  return (
    <Link href={href} className={`${BUTTON_BASE} ${variant === "primary" ? PRIMARY_ON : SECONDARY}`}>
      {children}
    </Link>
  );
}

export function AuthAlert({ tone = "error", children }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-2xl px-4 py-3 text-sm ring-1 ${ALERT_TONES[tone] || ALERT_TONES.error}`}
    >
      {children}
    </div>
  );
}

export function BackToLogin() {
  return (
    <Link
      href="/account/auth/login"
      className="inline-flex items-center gap-2 font-medium text-gray-600 transition hover:text-gray-900"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to login
    </Link>
  );
}

export default function AuthShell({ title, accent = "", subtitle = "", children, footer = null }) {
  return (
    <div className="relative isolate flex min-h-[calc(100vh-64px)] items-center justify-center overflow-hidden bg-gradient-to-br from-rose-50 via-white to-orange-50 px-4 py-12 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-red-200/40 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-20 h-72 w-72 rounded-full bg-orange-200/40 blur-3xl"
      />

      <div className="relative w-full max-w-md">
        <div className="fade-in-up rounded-3xl bg-white p-8 shadow-xl ring-1 ring-black/5 sm:p-10">
          <div className="mb-8 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-gray-400">
              {APP_NAME} · {APP_TAGLINE}
            </p>
            <h1 className="text-4xl font-bold leading-tight text-gray-900">
              {title}
              {accent ? (
                <>
                  {" "}
                  <span className="text-brand-gradient">{accent}</span>
                </>
              ) : null}
            </h1>
            {subtitle ? <p className="mt-3 text-sm leading-relaxed text-gray-600">{subtitle}</p> : null}
          </div>

          {children}

          {footer ? <div className="mt-6 text-center text-sm text-gray-600">{footer}</div> : null}
        </div>

        <ul className="mt-5 flex items-center justify-center gap-5 text-xs font-medium text-gray-500">
          <li className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-blue-500" aria-hidden="true" />
            Secure
          </li>
          <li className="inline-flex items-center gap-1.5">
            <CheckCircle className="h-4 w-4 text-green-500" aria-hidden="true" />
            Takes a minute
          </li>
        </ul>
      </div>
    </div>
  );
}
