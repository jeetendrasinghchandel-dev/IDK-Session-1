"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  Clock,
  Moon,
  Radar,
  Search,
  Sparkles,
  Sun,
} from "lucide-react";
import {
  OPPORTUNITY_CATEGORIES,
  TRUSTED_SOURCES,
  type OpportunityCategory,
} from "@/config/sources";
import {
  OpportunityCard,
  getDaysUntilDeadline,
} from "@/components/OpportunityCard";
import { ProgressTracker } from "@/components/ProgressTracker";
import { SourcesPanel } from "@/components/SourcesPanel";
import type {
  OpportunityResult,
  OpportunityType,
  PagePillUpdate,
  PipelineStepId,
  RadarSSEEvent,
  SourceStatus,
  UnderstoodQuery,
} from "@/lib/types";

const EXAMPLE_PRESETS = [
  {
    label: "Paid AI/ML internship, 3rd year B.Tech",
    lookingFor: "Paid AI/ML or data science internship, remote or Bengaluru",
    profile:
      "3rd year B.Tech CSE student in India. Skills: Python, PyTorch, scikit-learn, SQL, FastAPI. Built RAG and computer vision projects.",
    categories: ["Internships"] as ("All" | OpportunityCategory)[],
  },
  {
    label: "Hackathons for beginners in web dev",
    lookingFor: "Beginner-friendly online or India hackathons in web dev & AI",
    profile:
      "2nd year B.Tech IT student in Pune. Skills: React, Next.js, TypeScript, Tailwind CSS, Node.js. Looking for team hackathons with prizes.",
    categories: ["Hackathons"] as ("All" | OpportunityCategory)[],
  },
  {
    label: "Scholarships for engineering students",
    lookingFor: "Merit or need-based scholarships and research fellowships for B.Tech students",
    profile:
      "2nd year B.E. Computer Engineering student in India, CGPA 8.9, active in open source and robotics club.",
    categories: ["Scholarships", "Fellowships"] as ("All" | OpportunityCategory)[],
  },
];

const INITIAL_SOURCES: SourceStatus[] = TRUSTED_SOURCES.map((src) => ({
  ...src,
  status: "unused",
  opportunitiesFound: 0,
}));

const RESULT_TYPES: OpportunityType[] = [
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
];

function getTodayIsoClient(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function subscribePrefersDark(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getPrefersDarkSnapshot(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function getPrefersDarkServerSnapshot(): boolean {
  return false;
}

export default function HomePage() {
  const systemDark = useSyncExternalStore(
    subscribePrefersDark,
    getPrefersDarkSnapshot,
    getPrefersDarkServerSnapshot
  );
  const [darkOverride, setDarkOverride] = useState<boolean | null>(null);
  const darkMode = darkOverride ?? systemDark;
  const [lookingFor, setLookingFor] = useState("");
  const [profile, setProfile] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<
    ("All" | OpportunityCategory)[]
  >(["All"]);

  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<PipelineStepId | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [understood, setUnderstood] = useState<UnderstoodQuery | null>(null);
  const [pages, setPages] = useState<PagePillUpdate[]>([]);

  const [opportunities, setOpportunities] = useState<OpportunityResult[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>(INITIAL_SOURCES);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters & sorting
  const [typeFilter, setTypeFilter] = useState<"All" | OpportunityType>("All");
  const [closingSoonOnly, setClosingSoonOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"best" | "deadline">("best");

  const abortRef = useRef<AbortController | null>(null);
  const todayIso = useMemo(() => getTodayIsoClient(), []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  const toggleDarkMode = () => {
    setDarkOverride(!darkMode);
  };

  const toggleCategory = (cat: "All" | OpportunityCategory) => {
    if (cat === "All") {
      setSelectedCategories(["All"]);
      return;
    }

    setSelectedCategories((prev) => {
      const withoutAll = prev.filter((c) => c !== "All") as OpportunityCategory[];
      if (withoutAll.includes(cat)) {
        const next = withoutAll.filter((c) => c !== cat);
        return next.length === 0 ? ["All"] : next;
      }
      return [...withoutAll, cat];
    });
  };

  const applyPreset = (preset: (typeof EXAMPLE_PRESETS)[number]) => {
    setLookingFor(preset.lookingFor);
    setProfile(preset.profile);
    setSelectedCategories(preset.categories);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookingFor.trim() && !profile.trim()) {
      setErrorMsg("Tell us what you're looking for or share a few lines about yourself.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setErrorMsg(null);
    setHasSearched(false);
    setCurrentStep("understand");
    setStatusMessage("Starting radar...");
    setUnderstood(null);
    setPages([]);
    setOpportunities([]);
    setTypeFilter("All");
    setClosingSoonOnly(false);

    try {
      const response = await fetch("/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lookingFor,
          profile,
          categories: selectedCategories,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          data.error || "Unable to start opportunity search. Please try again."
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const line = chunk
            .split("\n")
            .find((l) => l.startsWith("data: "));
          if (!line) continue;

          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;

          const event = JSON.parse(jsonStr) as RadarSSEEvent;

          if (event.type === "step") {
            setCurrentStep(event.step);
            setStatusMessage(event.message);
          } else if (event.type === "understood") {
            setUnderstood(event.data);
          } else if (event.type === "page") {
            setPages((prev) => {
              const existingIdx = prev.findIndex((p) => p.url === event.page.url);
              if (existingIdx === -1) {
                return [...prev, event.page];
              }
              const updated = [...prev];
              updated[existingIdx] = event.page;
              return updated;
            });
          } else if (event.type === "complete") {
            setOpportunities(event.opportunities);
            setSources(event.sources);
            setHasSearched(true);
          } else if (event.type === "error") {
            setErrorMsg(event.message);
          }
        }
      }
    } catch (err) {
      if ((err as { name?: string }).name !== "AbortError") {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Something went wrong while searching. Please try again."
        );
      }
    } finally {
      setIsRunning(false);
    }
  };

  const filteredOpportunities = useMemo(() => {
    const filtered = opportunities.filter((opp) => {
      if (typeFilter !== "All" && opp.type !== typeFilter) return false;
      if (closingSoonOnly) {
        const days = getDaysUntilDeadline(opp.deadline_iso, todayIso);
        if (days === null || days < 0 || days > 14) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "deadline") {
        if (a.deadline_iso && b.deadline_iso) {
          const cmp = a.deadline_iso.localeCompare(b.deadline_iso);
          if (cmp !== 0) return cmp;
        } else if (a.deadline_iso && !b.deadline_iso) {
          return -1;
        } else if (!a.deadline_iso && b.deadline_iso) {
          return 1;
        }
        return b.fit_score - a.fit_score;
      }
      // Best match
      if (b.fit_score !== a.fit_score) return b.fit_score - a.fit_score;
      if (a.deadline_iso && b.deadline_iso) {
        return a.deadline_iso.localeCompare(b.deadline_iso);
      }
      if (a.deadline_iso && !b.deadline_iso) return -1;
      if (!a.deadline_iso && b.deadline_iso) return 1;
      return 0;
    });
  }, [opportunities, typeFilter, closingSoonOnly, sortBy, todayIso]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm dark:bg-indigo-500">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Opportunity Radar
              </span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 sm:inline-block">
                India · Live Web
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Toggle dark mode"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-12">
        {/* Hero */}
        <section className="mx-auto max-w-3xl text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl">
            Opportunity Radar
          </h1>
          <p className="mt-3 text-base text-slate-600 dark:text-slate-400 sm:text-lg">
            Live opportunities from 20 trusted sources, matched to you
          </p>
        </section>

        {/* Search Card */}
        <section className="mx-auto max-w-4xl rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="lookingFor"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                What are you looking for?
              </label>
              <input
                id="lookingFor"
                type="text"
                value={lookingFor}
                onChange={(e) => setLookingFor(e.target.value)}
                placeholder="e.g., paid ML internship, remote, or AI hackathons"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
              />
            </div>

            <div>
              <label
                htmlFor="profile"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                About you
              </label>
              <textarea
                id="profile"
                rows={3}
                value={profile}
                onChange={(e) => setProfile(e.target.value)}
                placeholder="Course, year, college/city, skills, and interests (e.g., 3rd year B.Tech CSE in Bhopal, Python, React, PyTorch, interested in AI/ML)"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
              />
            </div>

            {/* Category chips */}
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Categories
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["All", ...OPPORTUNITY_CATEGORIES] as const).map((cat) => {
                  const active = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "bg-indigo-600 text-white shadow-xs dark:bg-indigo-500"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Example preset buttons */}
            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Try an example:
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                {EXAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
                  >
                    <Sparkles className="h-3 w-3 text-indigo-500" />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Submit button */}
            <button
              type="submit"
              disabled={isRunning}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-base font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-65 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              <Search className="h-5 w-5" />
              <span>
                {isRunning ? "Scanning live sources..." : "Find opportunities"}
              </span>
            </button>
          </form>
        </section>

        {/* Friendly Error Alert */}
        {errorMsg && (
          <div className="mx-auto flex max-w-4xl items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <p className="font-semibold">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Live Progress Tracker */}
        <ProgressTracker
          currentStep={currentStep}
          statusMessage={statusMessage}
          understood={understood}
          pages={pages}
          isRunning={isRunning}
        />

        {/* Results Section */}
        {hasSearched && (
          <section className="space-y-5">
            {/* Filters bar */}
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTypeFilter("All")}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    typeFilter === "All"
                      ? "bg-indigo-600 text-white dark:bg-indigo-500"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  All ({opportunities.length})
                </button>
                {RESULT_TYPES.map((type) => {
                  const count = opportunities.filter((o) => o.type === type).length;
                  if (count === 0) return null;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setTypeFilter(type)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        typeFilter === type
                          ? "bg-indigo-600 text-white dark:bg-indigo-500"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {type} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setClosingSoonOnly((prev) => !prev)}
                  title="Show opportunities closing within 14 days"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    closingSoonOnly
                      ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Closing soon</span>
                </button>

                <select
                  aria-label="Sort opportunities"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as "best" | "deadline")
                  }
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="best">Sort: Best match</option>
                  <option value="deadline">Sort: Deadline</option>
                </select>
              </div>
            </div>

            {/* Cards grid or friendly empty state */}
            {filteredOpportunities.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredOpportunities.map((opp) => (
                  <OpportunityCard
                    key={opp.id}
                    opportunity={opp}
                    todayIso={todayIso}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
                <Radar className="mx-auto h-10 w-10 text-slate-400" />
                <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                  No currently open opportunities matched those filters
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  We never show expired listings as fallbacks. Try broadening your
                  keywords, selecting &ldquo;All&rdquo; categories, or turning off
                  the &ldquo;Closing soon&rdquo; filter.
                </p>
              </div>
            )}
          </section>
        )}

        {/* Collapsible Sources Panel */}
        <SourcesPanel sources={sources} />
      </main>
    </div>
  );
}
