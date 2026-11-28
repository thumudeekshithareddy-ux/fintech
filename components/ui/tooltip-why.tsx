"use client";

import * as React from "react";
import { HelpCircle } from "lucide-react";

export function WhyWeAskTooltip({
  buttonLabel,
  explanation,
}: {
  buttonLabel: string;
  explanation: string;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <div className="inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <HelpCircle className="h-3.5 w-3.5" />
        <span>{buttonLabel}</span>
      </button>
      {open ? (
        <div
          role="note"
          className="mt-1.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2 text-xs leading-relaxed text-emerald-950"
        >
          {explanation}
        </div>
      ) : null}
    </div>
  );
}
