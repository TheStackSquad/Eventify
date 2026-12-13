// frontend/src/components/auth/passwordChecklist.js

import React from "react";
import { Check, Circle } from "lucide-react";

export default function PasswordChecklist({ items }) {
  return (
    <ul aria-label="Password requirements" className="mt-2 space-y-1.5 text-sm">
      {items.map((item) => (
        <li key={item.id} className={`flex items-center gap-2 ${item.met ? "text-green-700" : "text-gray-500"}`}>
          {item.met ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Circle className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{item.label}</span>
          <span className="sr-only">{item.met ? "(done)" : "(not yet)"}</span>
        </li>
      ))}
    </ul>
  );
}
