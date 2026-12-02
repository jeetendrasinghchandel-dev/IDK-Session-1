import { GoogleGenAI, Type } from "@google/genai";
import { OPPORTUNITY_CATEGORIES, type OpportunityCategory } from "@/config/sources";
import { createLimiter } from "@/lib/concurrency";
import {
  FriendlyApiError,
  mapHttpStatusToFriendlyMessage,
} from "@/lib/errors";
import type { TinyFishSearchResult } from "@/lib/tinyfish";
import type {
  ExtractedOpportunity,
  OpportunityMode,
  OpportunityType,
  TriagedUrl,
  UnderstoodQuery,
} from "@/lib/types";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const MAX_PARALLEL_GEMINI_EXTRACTIONS = 2;
const MAX_PAGE_CHARS = 20_000;

function isRateLimitError(err: unknown): boolean {
  const status =
    (err as { status?: number })?.status ??
    (err as { statusCode?: number })?.statusCode;
  if (status === 429) return true;
  const msg = String((err as { message?: unknown })?.message ?? "").toLowerCase();
  return msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted");
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isRateLimitError(err) && attempt < maxRetries) {
        const delayMs = 5000 * (attempt + 1);
        console.warn(`[Gemini] Rate limited (429); retrying in ${delayMs}ms...`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Unreachable");
}

const geminiExtractLimiter = createLimiter(MAX_PARALLEL_GEMINI_EXTRACTIONS);

function getGeminiClient(): { ai: GoogleGenAI; model: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new FriendlyApiError(
      "Missing GEMINI_API_KEY in .env.local. Add your Gemini API key and restart the server.",
      "gemini",
      401
    );
  }
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  return { ai: new GoogleGenAI({ apiKey }), model };
}

function parseJsonResponse<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  try {
    return JSON.parse(rawText) as T;
  } catch {
    // Strip markdown fences just in case
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch (err) {
      console.error("[Gemini] Failed to parse JSON response:", err, rawText.slice(0, 300));
      return fallback;
    }
  }
}

function handleGeminiError(err: unknown): never {
  console.error("[Gemini] API call error:", err);
  if (err instanceof FriendlyApiError) throw err;
  const status =
    (err as { status?: number })?.status ??
    (err as { statusCode?: number })?.statusCode;
  if (typeof status === "number") {
    throw new FriendlyApiError(
      mapHttpStatusToFriendlyMessage(status, "gemini"),
      "gemini",
      status
    );
  }
  const msg = String((err as { message?: unknown })?.message ?? "").toLowerCase();
  if (msg.includes("api key") || msg.includes("401") || msg.includes("403")) {
    throw new FriendlyApiError("Your API key looks wrong", "gemini", 401);
  }
  if (msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted")) {
    throw new FriendlyApiError("Too many requests, wait a minute", "gemini", 429);
  }
  throw new FriendlyApiError(
    "Gemini could not analyze the results right now. Please try again.",
    "gemini"
  );
}

export async function understandStudentIntent(
  lookingFor: string,
  profile: string,
  todayIso: string
): Promise<UnderstoodQuery> {
  const { ai, model } = getGeminiClient();

  const prompt = `You are helping an Indian college student find currently open opportunities (internships, hackathons, competitions, scholarships, fellowships, open-source programs).

Today's date: ${todayIso}
What the student is looking for: "${lookingFor}"
Student profile: "${profile}"

Analyze the request and return JSON with:
- "categories": 1 to 6 matching categories strictly chosen from: ${OPPORTUNITY_CATEGORIES.join(", ")}
- "keywords": 5 to 8 specific, lowercase-friendly keywords/phrases (e.g. "machine learning", "NLP", "Python", "stipend")
- "skills": list of technical or domain skills extracted from the input
- "level": best matching academic stage from: "1st year", "2nd year", "3rd year", "final year", "graduate"
- "location_preference": "remote", a specific Indian city name, or "any"
- "search_queries": exactly 5 short, specific search queries combining the student's keywords with opportunity phrases like "internship apply", "hackathon registration open", "scholarship 2026-27 last date", "fellowship 2027 apply", tailored for India.`;

  try {
    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            categories: {
              type: Type.ARRAY,
              items: {
                type: Type.STRING,
                enum: [...OPPORTUNITY_CATEGORIES],
              },
            },
            keywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            skills: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            level: { type: Type.STRING },
            location_preference: { type: Type.STRING },
            search_queries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            "categories",
            "keywords",
            "skills",
            "level",
            "location_preference",
            "search_queries",
          ],
        },
      },
    }));

    const parsed = parseJsonResponse<Partial<UnderstoodQuery>>(response.text, {});
    const validCategories = (parsed.categories ?? []).filter((cat): cat is OpportunityCategory =>
      (OPPORTUNITY_CATEGORIES as readonly string[]).includes(cat)
    );

    return {
      categories: validCategories.length > 0 ? validCategories : [...OPPORTUNITY_CATEGORIES],
      keywords: (parsed.keywords ?? []).slice(0, 8),
      skills: parsed.skills ?? [],
      level: parsed.level || "3rd year",
      location_preference: parsed.location_preference || "any",
      search_queries: (parsed.search_queries ?? []).slice(0, 5),
    };
  } catch (err) {
    handleGeminiError(err);
  }
}

export async function triageSearchResults(
  results: TinyFishSearchResult[],
  keywords: string[],
  todayIso: string
): Promise<TriagedUrl[]> {
  if (results.length === 0) return [];
  const { ai, model } = getGeminiClient();

  const compactResults = results.map((r, idx) => ({
    index: idx,
    title: r.title,
    snippet: r.snippet,
    url: r.url,
    date: r.date ?? null,
  }));

  const prompt = `Today's date is ${todayIso}.
Target student keywords: ${keywords.join(", ")}

Below are search results. Pick the up to 8 MOST promising URLs that look like a SPECIFIC opportunity application/event page or a live listing page currently accepting applications.
STRICTLY REJECT:
- Listicles and blog posts ("top 10", "best", "how to", "tips", "roadmap", "guide")
- News recaps, announcements of past events, winners/results pages
- Anything clearly past its date relative to ${todayIso}

Return a JSON array of up to 8 objects: [{ "url": string, "reason": string }].

Search results:
${JSON.stringify(compactResults, null, 2)}`;

  try {
    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              url: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ["url", "reason"],
          },
        },
      },
    }));

    const parsed = parseJsonResponse<TriagedUrl[]>(response.text, []);
    const validUrlSet = new Set(results.map((r) => r.url));
    return parsed
      .filter((item) => item && typeof item.url === "string" && validUrlSet.has(item.url))
      .slice(0, 8);
  } catch (err) {
    handleGeminiError(err);
  }
}

export interface ExtractPageInput {
  text: string;
  pageUrl: string;
  sourceName: string;
  todayIso: string;
  keywords: string[];
  profile: string;
}

const VALID_TYPES: OpportunityType[] = [
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
];

const VALID_MODES: OpportunityMode[] = [
  "Online",
  "In-person",
  "Hybrid",
  "Remote",
  "Unknown",
];

export async function extractOpportunitiesFromPage(
  input: ExtractPageInput
): Promise<ExtractedOpportunity[]> {
  const trimmedText = input.text.slice(0, MAX_PAGE_CHARS);
  if (trimmedText.trim().length < 80) {
    return [];
  }

  return geminiExtractLimiter(async () => {
    const { ai, model } = getGeminiClient();

    const prompt = `Today's date: ${input.todayIso}
Source name: ${input.sourceName}
Page URL: ${input.pageUrl}
Student keywords: ${input.keywords.join(", ")}
Student profile: ${input.profile}

Instruction:
Extract ONLY real, specific opportunities that are currently open or upcoming as of today (${input.todayIso}). Ignore ads, navigation, and expired items. If the page only shows past dates or the program is between cycles, return an empty array. NEVER invent or guess deadlines. Return a JSON array, max 10 items, with fields:
- title (string)
- organization (string)
- type (one of: "Internship", "Hackathon", "Competition", "Scholarship", "Fellowship", "Open Source")
- mode (one of: "Online", "In-person", "Hybrid", "Remote", "Unknown")
- location (string, e.g. "India", "Remote", "Bengaluru")
- deadline_text (string as shown on page, or "Not listed" if absent)
- deadline_iso (YYYY-MM-DD or null if no clear date is given)
- eligibility (one line)
- stipend_or_prize (string or null)
- link (the specific opportunity URL if present in the page as a full https URL, otherwise "${input.pageUrl}")
- evidence (short quote from the page showing the deadline or open status)
- keyword_matches (array of matching user keywords)
- fit_score (integer 1-10, based on keywords, skills, level, location)
- why_it_fits (one sentence written directly to the student)

Page content (first ${MAX_PAGE_CHARS} chars):
---
${trimmedText}
---`;

    try {
      const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                organization: { type: Type.STRING },
                type: { type: Type.STRING, enum: VALID_TYPES },
                mode: { type: Type.STRING, enum: VALID_MODES },
                location: { type: Type.STRING },
                deadline_text: { type: Type.STRING },
                deadline_iso: { type: Type.STRING, nullable: true },
                eligibility: { type: Type.STRING },
                stipend_or_prize: { type: Type.STRING, nullable: true },
                link: { type: Type.STRING },
                evidence: { type: Type.STRING },
                keyword_matches: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                fit_score: { type: Type.INTEGER },
                why_it_fits: { type: Type.STRING },
              },
              required: [
                "title",
                "organization",
                "type",
                "mode",
                "location",
                "deadline_text",
                "deadline_iso",
                "eligibility",
                "stipend_or_prize",
                "link",
                "evidence",
                "keyword_matches",
                "fit_score",
                "why_it_fits",
              ],
            },
          },
        },
      }));

      const parsed = parseJsonResponse<ExtractedOpportunity[]>(response.text, []);
      if (!Array.isArray(parsed)) return [];

      return parsed.slice(0, 10).map((item) => {
        const safeLink = normalizeLink(item.link, input.pageUrl);
        return {
          title: String(item.title ?? "").trim(),
          organization: String(item.organization ?? input.sourceName).trim(),
          type: VALID_TYPES.includes(item.type) ? item.type : "Internship",
          mode: VALID_MODES.includes(item.mode) ? item.mode : "Unknown",
          location: String(item.location ?? "India").trim() || "India",
          deadline_text: String(item.deadline_text ?? "").trim() || "Deadline not listed",
          deadline_iso: normalizeIsoDate(item.deadline_iso),
          eligibility: String(item.eligibility ?? "Check opportunity page for eligibility").trim(),
          stipend_or_prize: item.stipend_or_prize ? String(item.stipend_or_prize).trim() : null,
          link: safeLink,
          evidence: String(item.evidence ?? "").trim(),
          keyword_matches: Array.isArray(item.keyword_matches)
            ? item.keyword_matches.map(String)
            : [],
          fit_score: clampScore(item.fit_score),
          why_it_fits: String(item.why_it_fits ?? "").trim(),
        };
      });
    } catch (err) {
      handleGeminiError(err);
    }
  });
}

function normalizeLink(rawLink: string | undefined, fallbackUrl: string): string {
  if (!rawLink) return fallbackUrl;
  const trimmed = rawLink.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      return new URL(trimmed).toString();
    } catch {
      return fallbackUrl;
    }
  }
  if (trimmed.startsWith("/")) {
    try {
      return new URL(trimmed, fallbackUrl).toString();
    } catch {
      return fallbackUrl;
    }
  }
  return fallbackUrl;
}

function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = Date.parse(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed)) return null;
  return trimmed;
}

function clampScore(score: unknown): number {
  const num = Number(score);
  if (!Number.isFinite(num)) return 5;
  return Math.max(1, Math.min(10, Math.round(num)));
}
