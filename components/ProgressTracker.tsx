"use client";

import { CheckCircle2, Circle, Loader2, Sparkles } from "lucide-react";
import type { PagePillUpdate, PipelineStepId, UnderstoodQuery } from "@/lib/types";

const STEPS: Array<{ id: PipelineStepId; label: string }> = [
  { id: "understand", label: "Understanding you" },
  { id: "search", label: "Searching trusted sites" },
  { id: "read", label: "Reading pages" },
  { id: "match", label: "Matching" },
  { id: "done", label: "Done" },
];

interface ProgressTrackerProps {
  currentStep: PipelineStepId | null;
  statusMessage: string;
  understood: UnderstoodQuery | null;
  pages: PagePillUpdate[];
  isRunning: boolean;
}

export function ProgressTracker({
  currentStep,
  statusMessage,
  understood,
  pages,
  isRunning,
}: ProgressTrackerProps) {
  if (!currentStep && !understood && pages.length === 0) {
    return null;
  }

  const currentIdx = currentStep
    ? STEPS.findIndex((s) => s.id === currentStep)
    : -1;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
      {/* Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {STEPS.map((step, idx) => {
            const isDone =
              currentStep === "done" ? true : idx < currentIdx;
            const isActive =
              currentStep !== "done" && idx === currentIdx && isRunning;

            return (
              <div key={step.id} className="flex items-center gap-2 text-sm">
                {isDone ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : isActive ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-700" />
                )}
                <span
                  className={
                    isDone
                      ? "font-medium text-slate-800 dark:text-slate-200"
                      : isActive
                        ? "font-semibold text-indigo-600 dark:text-indigo-400"
                        : "text-slate-400 dark:text-slate-500"
                  }
                >
                  {step.label}
                </span>
                {idx < STEPS.length - 1 && (
                  <span className="hidden text-slate-300 dark:text-slate-700 sm:inline">
                    →
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {statusMessage && (
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {statusMessage}
          </p>
        )}
      </div>

      {/* Extracted keywords */}
      {understood && understood.keywords.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <span>What AI understood</span>
            <span className="font-normal normal-case text-slate-400 dark:text-slate-500">
              · {understood.level} · {understood.location_preference}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {understood.keywords.map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-600/15 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/20"
              >
                {kw}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Live page pills */}
      {pages.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pages being read ({pages.filter((p) => p.status !== "reading").length}/
            {pages.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {pages.map((p) => {
              const badgeStyles =
                p.status === "ok"
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20"
                  : p.status === "thin"
                    ? "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20"
                    : p.status === "failed"
                      ? "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20"
                      : "bg-slate-100 text-slate-600 ring-slate-300/60 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700";

              const dotColor =
                p.status === "ok"
                  ? "bg-emerald-500"
                  : p.status === "thin"
                    ? "bg-amber-500"
                    : p.status === "failed"
                      ? "bg-rose-500"
                      : "bg-indigo-500 animate-pulse";

              return (
                <span
                  key={p.url}
                  title={`${p.url}${p.chars !== undefined ? ` (${p.chars} chars)` : ""}`}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${badgeStyles}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                  <span className="max-w-[180px] truncate">{p.label}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
