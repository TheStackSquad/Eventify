// frontend/src/components/auth/authField.js
//
// One labelled input for the account screens: optional icon, a show/hide toggle for passwords, an error or a hint underneath.

"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export default function AuthField({
  id,
  label,
  icon: Icon = null,
  type = "text",
  value,
  onChange,
  error = "",
  hint = "",
  disabled = false,
  autoComplete,
  autoFocus = false,
  placeholder = "",
  isPassword = false,
}) {
  const [shown, setShown] = useState(false);
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const inputType = isPassword ? (shown ? "text" : "password") : type;

  return (
    <div className="mb-5">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-gray-700">
        {label}
      </label>

      <div className="relative">
        {Icon ? (
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-gray-400">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
        ) : null}

        <input
          id={id}
          name={id}
          type={inputType}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          className={`w-full rounded-2xl border bg-white py-3.5 text-gray-900 shadow-sm transition duration-150 placeholder:text-gray-400 focus:border-amber-400 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400 ${
            Icon ? "pl-12" : "pl-4"
          } ${isPassword ? "pr-12" : "pr-4"} ${error ? "border-red-300" : "border-gray-200"}`}
        />

        {isPassword ? (
          <button
            type="button"
            onClick={() => setShown((current) => !current)}
            disabled={disabled}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            className="absolute inset-y-0 right-0 flex items-center pr-4 text-gray-500 transition hover:text-red-600 disabled:opacity-40"
          >
            {shown ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
          </button>
        ) : null}
      </div>

      {error ? (
        <p id={`${id}-error`} className="mt-2 text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-2 text-sm text-gray-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
