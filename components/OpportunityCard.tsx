"use client";

import {
  Award,
  Calendar,
  ExternalLink,
  MapPin,
  UserCheck,
} from "lucide-react";
import type { OpportunityResult, OpportunityType } from "@/lib/types";

const TYPE_BADGE_COLORS: Record<OpportunityType, string> = {
  Internship:
    "bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25",
  Hackathon:
    "bg-purple-50 text-purple-700 ring-purple-600/20 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-400/25",
  Competition:
    "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25",
  Scholarship:
    "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25",
  Fellowship:
    "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/25",
  "Open Source":
    "bg-teal-50 text-teal-700 ring-teal-600/20 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-400/25",
};

export function getDaysUntilDeadline(
  deadlineIso: string | null,
  todayIso: string
): number | null {
  if (!deadlineIso) return null;
  const deadlineTime = Date.parse(`${deadlineIso}T00:00:00Z`);
  const todayTime = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(deadlineTime) || Number.isNaN(todayTime)) return null;
  return Math.round((deadlineTime - todayTime) / (1000 * 60 * 60 * 24));
}

interface OpportunityCardProps {
  opportunity: OpportunityResult;
  todayIso: string;
}

export function OpportunityCard({
  opportunity,
  todayIso,
}: OpportunityCardProps) {
  const daysLeft = getDaysUntilDeadline(opportunity.deadline_iso, todayIso);
  const isUrgent = daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;
  const isNoDeadline = opportunity.deadline_iso === null;

  const fitCircleColor =
    opportunity.fit_score >= 8
      ? "bg-emerald-50 text-emerald-700 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30"
      : opportunity.fit_score >= 5
        ? "bg-amber-50 text-amber-700 ring-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30"
        : "bg-slate-100 text-slate-600 ring-slate-400/30 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/40";

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40">
      <div>
        {/* Top row: Type badge + Fit score circle */}
        <div className="flex items-start justify-between gap-3">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
              TYPE_BADGE_COLORS[opportunity.type] ?? TYPE_BADGE_COLORS.Internship
            }`}
          >
            {opportunity.type}
          </span>

          <div
            title={`Profile fit score: ${opportunity.fit_score}/10`}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ring-2 ${fitCircleColor}`}
          >
            {opportunity.fit_score}
          </div>
        </div>

        {/* Title & Organization */}
        <h3 className="mt-3 text-base font-semibold leading-snug text-slate-900 dark:text-slate-100">
          {opportunity.title}
        </h3>
        <p className="mt-0.5 text-sm font-medium text-slate-600 dark:text-slate-400">
          {opportunity.organization}
        </p>

        {/* Metadata rows */}
        <div className="mt-3.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              {opportunity.mode}
              {opportunity.location ? ` · ${opportunity.location}` : ""}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Calendar
              className={`h-3.5 w-3.5 shrink-0 ${
                isUrgent
                  ? "text-rose-500"
                  : isNoDeadline
                    ? "text-slate-400"
                    : "text-slate-400"
              }`}
            />
            {isNoDeadline ? (
              <span className="text-slate-400 dark:text-slate-500">
                Deadline not listed - check link
              </span>
            ) : isUrgent ? (
              <span className="font-semibold text-rose-600 dark:text-rose-400">
                {opportunity.deadline_text}
                {daysLeft === 0
                  ? " (Closes today)"
                  : daysLeft === 1
                    ? " (1 day left)"
                    : ` (${daysLeft} days left)`}
              </span>
            ) : (
              <span>{opportunity.deadline_text}</span>
            )}
          </div>

          {opportunity.stipend_or_prize && (
            <div className="flex items-center gap-1.5">
              <Award className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {opportunity.stipend_or_prize}
              </span>
            </div>
          )}

          <div className="flex items-start gap-1.5">
            <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="line-clamp-2">{opportunity.eligibility}</span>
          </div>
        </div>

        {/* Why it fits */}
        {opportunity.why_it_fits && (
          <p className="mt-3.5 rounded-xl bg-slate-50 px-3 py-2 text-xs italic leading-relaxed text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
            &ldquo;{opportunity.why_it_fits}&rdquo;
          </p>
        )}

        {/* Matched keyword chips */}
        {opportunity.keyword_matches.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {opportunity.keyword_matches.slice(0, 5).map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center rounded-md bg-indigo-50/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
              >
                {kw}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
        <span className="truncate text-xs text-slate-500 dark:text-slate-400">
          via {opportunity.source_name}
        </span>

        <a
          href={opportunity.link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          <span>Apply / View</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </article>
  );
}
