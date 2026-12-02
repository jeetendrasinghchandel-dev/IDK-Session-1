import { NextRequest } from "next/server";
import {
  OPPORTUNITY_CATEGORIES,
  TRUSTED_SOURCES,
  findTrustedSourceByUrl,
  type OpportunityCategory,
} from "@/config/sources";
import { toFriendlyErrorMessage } from "@/lib/errors";
import {
  extractOpportunitiesFromPage,
  triageSearchResults,
  understandStudentIntent,
} from "@/lib/gemini";
import {
  fetchPagesWithCache,
  searchTinyFish,
  type TinyFishSearchResult,
} from "@/lib/tinyfish";
import type {
  OpportunityResult,
  RadarRequestBody,
  RadarSSEEvent,
  SourceStatus,
} from "@/lib/types";
import { validateDedupeAndRank } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const OPEN_WEB_EXCLUDE_DOMAINS = [
  "instagram.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "youtube.com",
  "reddit.com",
  "pinterest.com",
  "quora.com",
  "medium.com",
];

function formatDateIsoInIST(date: Date): string {
  // Format YYYY-MM-DD in Asia/Kolkata
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getHostnameLabel(url: string): string {
  const trusted = findTrustedSourceByUrl(url);
  if (trusted) return trusted.name;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function toKeywordSlug(keyword: string): string {
  return keyword
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function dedupeAndCapSearchResults(
  results: TinyFishSearchResult[],
  maxPerDomain = 3
): TinyFishSearchResult[] {
  const seenUrls = new Set<string>();
  const domainCounts = new Map<string, number>();
  const merged: TinyFishSearchResult[] = [];

  for (const item of results) {
    if (!item.url) continue;
    let normalizedUrl: string;
    let domain: string;
    try {
      const parsed = new URL(item.url);
      normalizedUrl = parsed.toString();
      domain = parsed.hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      continue;
    }

    if (seenUrls.has(normalizedUrl)) continue;
    const count = domainCounts.get(domain) ?? 0;
    if (count >= maxPerDomain) continue;

    seenUrls.add(normalizedUrl);
    domainCounts.set(domain, count + 1);
    merged.push({ ...item, url: normalizedUrl });
  }

  return merged;
}

export async function POST(req: NextRequest) {
  let body: RadarRequestBody;
  try {
    body = (await req.json()) as RadarRequestBody;
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const lookingFor = String(body.lookingFor ?? "").trim();
  const profile = String(body.profile ?? "").trim();

  if (!lookingFor && !profile) {
    return Response.json(
      { error: "Please describe what you are looking for or share your profile." },
      { status: 400 }
    );
  }

  const requestedCategories = Array.isArray(body.categories)
    ? body.categories
    : ["All"];
  const useAllCategories =
    requestedCategories.length === 0 || requestedCategories.includes("All");

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: RadarSSEEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          // Stream closed by client
        }
      };

      try {
        const now = new Date();
        const todayIso = formatDateIsoInIST(now);
        const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
        const afterDateIso = formatDateIsoInIST(sixtyDaysAgo);

        // ============================================================
        // STEP 1 - UNDERSTAND (Gemini)
        // ============================================================
        send({
          type: "step",
          step: "understand",
          message: "Understanding your profile and search intent...",
        });

        const understood = await understandStudentIntent(
          lookingFor || profile,
          profile || lookingFor,
          todayIso
        );

        const activeCategories: OpportunityCategory[] = useAllCategories
          ? understood.categories
          : requestedCategories.filter((c): c is OpportunityCategory =>
              (OPPORTUNITY_CATEGORIES as readonly string[]).includes(c)
            );

        const effectiveCategories =
          activeCategories.length > 0
            ? activeCategories
            : [...OPPORTUNITY_CATEGORIES];

        console.log("[Step 1 - Understand] Categories:", effectiveCategories);
        console.log("[Step 1 - Understand] Keywords:", understood.keywords);
        console.log("[Step 1 - Understand] Queries:", understood.search_queries);

        send({
          type: "understood",
          data: {
            ...understood,
            categories: effectiveCategories,
          },
        });

        // ============================================================
        // STEP 2 - GATHER (A: Search + B: Listing URLs in parallel)
        // ============================================================
        send({
          type: "step",
          step: "search",
          message: "Searching trusted sites and preparing source listings...",
        });

        const selectedSources = TRUSTED_SOURCES.filter((s) =>
          effectiveCategories.includes(s.category)
        );
        const selectedDomains = Array.from(
          new Set(selectedSources.map((s) => s.domain))
        );

        const queries =
          understood.search_queries.length > 0
            ? understood.search_queries
            : [lookingFor || "student internship hackathon scholarship India"];

        const bestQuery = queries[0];

        // Build Internshala keyword URLs if Internships category is active
        const internshalaKeywordUrls = new Set<string>();
        if (effectiveCategories.includes("Internships")) {
          const topTwoKeywords = understood.keywords.slice(0, 2);
          for (const kw of topTwoKeywords) {
            const slug = toKeywordSlug(kw);
            if (slug) {
              internshalaKeywordUrls.add(
                `https://internshala.com/internships/${slug}-internship/`
              );
            }
          }
        }

        const listingUrls = selectedSources.map((s) => s.url);

        // Run A (trusted domain searches + 1 open-web search)
        const trustedSearchPromises = queries.map((q) =>
          searchTinyFish({
            query: q,
            location: "IN",
            language: "en",
            after_date: afterDateIso,
            include_domains: selectedDomains,
          })
        );

        const openWebSearchPromise = searchTinyFish({
          query: bestQuery,
          location: "IN",
          language: "en",
          after_date: afterDateIso,
          exclude_domains: OPEN_WEB_EXCLUDE_DOMAINS,
        });

        const searchSettled = await Promise.allSettled([
          ...trustedSearchPromises,
          openWebSearchPromise,
        ]);

        const searchResponses = [];
        let firstSearchError: unknown = null;
        for (const outcome of searchSettled) {
          if (outcome.status === "fulfilled") {
            searchResponses.push(outcome.value);
          } else {
            firstSearchError ??= outcome.reason;
            const errStatus = (outcome.reason as { statusCode?: number })?.statusCode;
            if (errStatus === 401 || errStatus === 402 || errStatus === 429) {
              throw outcome.reason;
            }
            console.warn("[Step 2 - Gather] Search query failed:", outcome.reason);
          }
        }

        if (searchResponses.length === 0 && firstSearchError) {
          throw firstSearchError;
        }

        const rawSearchResults = searchResponses.flatMap((r) => r.results);
        const mergedSearchResults = dedupeAndCapSearchResults(rawSearchResults, 3);

        console.log(
          `[Step 2 - Gather] Raw search results: ${rawSearchResults.length}, merged & capped (<=3/domain): ${mergedSearchResults.length}`
        );

        // ============================================================
        // STEP 3 - TRIAGE SEARCH RESULTS (Gemini)
        // ============================================================
        const triaged = await triageSearchResults(
          mergedSearchResults,
          understood.keywords,
          todayIso
        );

        console.log(`[Step 3 - Triage] Selected ${triaged.length} URLs:`);
        for (const t of triaged) {
          console.log(`  - ${t.url} | Reason: ${t.reason}`);
        }

        // ============================================================
        // STEP 4 - FETCH (listing pages + Internshala keyword pages + triaged)
        // ============================================================
        const urlsToFetch = Array.from(
          new Set([
            ...listingUrls,
            ...Array.from(internshalaKeywordUrls),
            ...triaged.map((t) => t.url),
          ])
        );

        send({
          type: "step",
          step: "read",
          message: `Reading ${urlsToFetch.length} live pages via TinyFish Fetch...`,
        });

        for (const url of urlsToFetch) {
          send({
            type: "page",
            page: {
              url,
              label: getHostnameLabel(url),
              status: "reading",
            },
          });
        }

        const fetchedPagesMap = await fetchPagesWithCache(
          urlsToFetch,
          (page, fromCache) => {
            console.log(
              `[Step 4 - Fetch] ${page.url} -> ${page.status} (${page.text.length} chars)${fromCache ? " [cache]" : ""}${page.error ? ` [err: ${page.error}]` : ""}`
            );
            send({
              type: "page",
              page: {
                url: page.url,
                label: getHostnameLabel(page.url),
                status: page.status,
                chars: page.text.length,
              },
            });
          }
        );

        // ============================================================
        // STEP 5 - EXTRACT AND MATCH (Gemini, max 4 parallel)
        // ============================================================
        send({
          type: "step",
          step: "match",
          message: "Extracting open opportunities and scoring fit...",
        });

        const pagesToExtract = Array.from(fetchedPagesMap.values()).filter((page) => {
          if (page.status === "failed") return false;
          // Per spec: ignore Internshala keyword URL if it fails or returns thin text
          if (internshalaKeywordUrls.has(page.url) && page.status === "thin") {
            console.log(
              `[Step 4 - Fetch] Ignoring thin Internshala keyword URL: ${page.url} (${page.text.length} chars)`
            );
            return false;
          }
          return page.text.length >= 100;
        });

        const extractedPerPage = await Promise.all(
          pagesToExtract.map(async (page) => {
            const trustedSource = findTrustedSourceByUrl(page.url);
            const sourceName = trustedSource
              ? trustedSource.name
              : getHostnameLabel(page.url);

            const items = await extractOpportunitiesFromPage({
              text: page.text,
              pageUrl: page.url,
              sourceName,
              todayIso,
              keywords: understood.keywords,
              profile: `${lookingFor}\n${profile}`.trim(),
            });

            console.log(
              `[Step 5 - Extract] ${sourceName} (${page.url}) -> ${items.length} items`
            );

            return items.map((item, idx): OpportunityResult => ({
              ...item,
              id: `${sourceName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${idx}-${Math.random()
                .toString(36)
                .slice(2, 7)}`,
              source_name: sourceName,
              source_url: page.url,
            }));
          })
        );

        const allExtracted = extractedPerPage.flat();

        // ============================================================
        // STEP 6 - VALIDATE AND RANK (in code, not AI)
        // ============================================================
        const { opportunities, droppedExpired } = validateDedupeAndRank(
          allExtracted,
          todayIso,
          30
        );

        console.log(
          `[Step 6 - Validate] Extracted raw: ${allExtracted.length}, dropped expired: ${droppedExpired.length}, final ranked: ${opportunities.length}`
        );
        for (const dropped of droppedExpired) {
          console.log(
            `  [Dropped Expired] "${dropped.title}" (${dropped.deadline_iso}) from ${dropped.source}`
          );
        }

        const selectedUrlSet = new Set(selectedSources.map((s) => s.url));
        const sourcesStatus: SourceStatus[] = TRUSTED_SOURCES.map((source) => {
          if (!selectedUrlSet.has(source.url)) {
            return {
              ...source,
              status: "unused",
              opportunitiesFound: 0,
            };
          }

          const primaryPage = fetchedPagesMap.get(source.url);
          const countForSource = opportunities.filter(
            (opp) => opp.source_name === source.name
          ).length;

          return {
            ...source,
            status: primaryPage?.status ?? "failed",
            chars: primaryPage?.text.length ?? 0,
            opportunitiesFound: countForSource,
          };
        });

        send({
          type: "step",
          step: "done",
          message: `Found ${opportunities.length} open opportunities.`,
        });

        send({
          type: "complete",
          opportunities,
          sources: sourcesStatus,
          stats: {
            searchResultsCount: mergedSearchResults.length,
            triagedCount: triaged.length,
            pagesFetched: fetchedPagesMap.size,
            extractedRawCount: allExtracted.length,
            droppedExpiredCount: droppedExpired.length,
          },
        });
      } catch (err) {
        const friendlyMessage = toFriendlyErrorMessage(err);
        console.error("[Pipeline Error]", friendlyMessage, err);
        send({
          type: "error",
          message: friendlyMessage,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
