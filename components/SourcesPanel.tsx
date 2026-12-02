"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Database, ExternalLink } from "lucide-react";
import type { SourceStatus } from "@/lib/types";

interface SourcesPanelProps {
  sources: SourceStatus[];
}

export function SourcesPanel({ sources }: SourcesPanelProps) {
  const [isOpen, setIsOpen] = useState(false);

  const okCount = sources.filter((s) => s.status === "ok").length;
  const thinCount = sources.filter((s) => s.status === "thin").length;
  const failedCount = sources.filter((s) => s.status === "failed").length;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40 sm:px-6"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>Sources ({sources.length})</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {okCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {okCount} ok
              </span>
            )}
            {thinCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {thinCount} thin
              </span>
            )}
            {failedCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                {failedCount} failed
              </span>
            )}
          </div>
        </div>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-slate-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" />
        )}
      </button>

      {isOpen && (
        <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {sources.map((src) => {
              const dotClass =
                src.status === "ok"
                  ? "bg-emerald-500"
                  : src.status === "thin"
                    ? "bg-amber-500"
                    : src.status === "failed"
                      ? "bg-rose-500"
                      : "bg-slate-300 dark:bg-slate-600";

              const statusLabel =
                src.status === "ok"
                  ? "OK"
                  : src.status === "thin"
                    ? "Thin text"
                    : src.status === "failed"
                      ? "Failed"
                      : "Not used";

              return (
                <div
                  key={src.url}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        title={statusLabel}
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
                      />
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 truncate font-medium text-slate-800 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-400"
                      >
                        <span className="truncate">{src.name}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                      </a>
                    </div>
                    <p className="mt-0.5 pl-4.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {src.category} · {statusLabel}
                      {src.jsHeavy ? " · JS-heavy" : ""}
                    </p>
                  </div>
                  <span
                    title="Opportunities matched from this source"
                    className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
                  >
                    {src.opportunitiesFound}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
