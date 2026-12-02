import { createLimiter, sleep } from "@/lib/concurrency";
import {
  FriendlyApiError,
  mapHttpStatusToFriendlyMessage,
} from "@/lib/errors";

const SEARCH_ENDPOINT = "https://api.search.tinyfish.ai";
const FETCH_ENDPOINT = "https://api.fetch.tinyfish.ai";
const SEARCH_TIMEOUT_MS = 15_000;
const FETCH_TIMEOUT_MS = 150_000;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_PARALLEL_TINYFISH = 4;
const MAX_URLS_PER_FETCH = 10;

// Shared module-level concurrency limiter (max 4 parallel TinyFish calls)
const tinyfishLimiter = createLimiter(MAX_PARALLEL_TINYFISH);

let hasLoggedFirstSearchRaw = false;

export interface TinyFishSearchParams {
  query: string;
  location?: string;
  language?: string;
  after_date?: string;
  include_domains?: string[];
  exclude_domains?: string[];
}

export interface TinyFishSearchResult {
  position: number;
  title: string;
  snippet: string;
  url: string;
  site_name: string;
  date?: string;
}

export interface TinyFishSearchResponse {
  query?: string;
  results: TinyFishSearchResult[];
  total_results?: number;
  page?: number;
}

export interface TinyFishFetchResultItem {
  url: string;
  final_url?: string;
  title?: string;
  text?: string;
  description?: string;
  language?: string;
  format?: string;
}

export interface TinyFishFetchErrorItem {
  url: string;
  error: string;
}

export interface TinyFishFetchResponse {
  results: TinyFishFetchResultItem[];
  errors: TinyFishFetchErrorItem[];
}

export interface CachedFetchedPage {
  url: string;
  finalUrl: string;
  title: string;
  text: string;
  status: "ok" | "thin" | "failed";
  error?: string;
  fetchedAt: number;
}

// 30-minute in-memory page cache keyed by URL
const pageCache = new Map<string, CachedFetchedPage>();

function getTinyFishApiKey(): string {
  const key = process.env.TINYFISH_API_KEY?.trim();
  if (!key || key === "your_tinyfish_api_key_here") {
    throw new FriendlyApiError(
      "Missing TINYFISH_API_KEY in .env.local. Add your TinyFish API key and restart the server.",
      "tinyfish",
      401
    );
  }
  return key;
}

async function tinyfishRequest(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const apiKey = getTinyFishApiKey();

  const executeAttempt = async (): Promise<Response> => {
    try {
      return await fetch(url, {
        ...init,
        headers: {
          "X-API-Key": apiKey,
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      console.error("[TinyFish] Network/timeout error:", err);
      throw new FriendlyApiError("Couldn't reach TinyFish", "tinyfish");
    }
  };

  return tinyfishLimiter(async () => {
    let res = await executeAttempt();

    // Retry once on 429 after 3 seconds
    if (res.status === 429) {
      console.warn("[TinyFish] Received 429 rate limit; retrying once after 3s...");
      await sleep(3000);
      res = await executeAttempt();
    }

    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      console.error(
        `[TinyFish] HTTP ${res.status} from ${url}:`,
        bodyText.slice(0, 300)
      );
      throw new FriendlyApiError(
        mapHttpStatusToFriendlyMessage(res.status, "tinyfish"),
        "tinyfish",
        res.status
      );
    }

    return res;
  });
}

export async function searchTinyFish(
  params: TinyFishSearchParams
): Promise<TinyFishSearchResponse> {
  const qs = new URLSearchParams();
  qs.set("query", params.query);
  qs.set("location", params.location ?? "IN");
  qs.set("language", params.language ?? "en");

  if (params.after_date) {
    qs.set("after_date", params.after_date);
  }
  if (params.include_domains && params.include_domains.length > 0) {
    qs.set("include_domains", params.include_domains.join(","));
  }
  if (params.exclude_domains && params.exclude_domains.length > 0) {
    qs.set("exclude_domains", params.exclude_domains.join(","));
  }

  const fullUrl = `${SEARCH_ENDPOINT}?${qs.toString()}`;
  const res = await tinyfishRequest(fullUrl, { method: "GET" }, SEARCH_TIMEOUT_MS);
  const rawJson = (await res.json()) as TinyFishSearchResponse;

  if (!hasLoggedFirstSearchRaw) {
    hasLoggedFirstSearchRaw = true;
    console.log(
      "[TinyFish Search] Raw response of first call:",
      JSON.stringify(rawJson, null, 2)
    );
  }

  return {
    query: rawJson.query ?? params.query,
    results: Array.isArray(rawJson.results) ? rawJson.results : [],
    total_results: rawJson.total_results,
    page: rawJson.page,
  };
}

export async function fetchTinyFishBatch(
  urls: string[]
): Promise<TinyFishFetchResponse> {
  if (urls.length === 0) {
    return { results: [], errors: [] };
  }
  if (urls.length > MAX_URLS_PER_FETCH) {
    throw new Error(`TinyFish Fetch supports at most ${MAX_URLS_PER_FETCH} URLs per batch`);
  }

  const res = await tinyfishRequest(
    FETCH_ENDPOINT,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        urls,
        format: "markdown",
      }),
    },
    FETCH_TIMEOUT_MS
  );

  const data = (await res.json()) as Partial<TinyFishFetchResponse>;
  return {
    results: Array.isArray(data.results) ? data.results : [],
    errors: Array.isArray(data.errors) ? data.errors : [],
  };
}

export function getCachedPage(url: string): CachedFetchedPage | undefined {
  const entry = pageCache.get(url);
  if (!entry) return undefined;
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    pageCache.delete(url);
    return undefined;
  }
  return entry;
}

export async function fetchPagesWithCache(
  urls: string[],
  onPageResult?: (page: CachedFetchedPage, fromCache: boolean) => void
): Promise<Map<string, CachedFetchedPage>> {
  const uniqueUrls = Array.from(new Set(urls));
  const resultMap = new Map<string, CachedFetchedPage>();
  const uncached: string[] = [];

  for (const url of uniqueUrls) {
    const cached = getCachedPage(url);
    if (cached) {
      resultMap.set(url, cached);
      onPageResult?.(cached, true);
    } else {
      uncached.push(url);
    }
  }

  // Split uncached URLs into batches of max 10
  const batches: string[][] = [];
  for (let i = 0; i < uncached.length; i += MAX_URLS_PER_FETCH) {
    batches.push(uncached.slice(i, i + MAX_URLS_PER_FETCH));
  }

  await Promise.all(
    batches.map(async (batch) => {
      const response = await fetchTinyFishBatch(batch);
      const now = Date.now();
      const handledUrls = new Set<string>();

      for (const item of response.results) {
        const keyUrl = item.url;
        handledUrls.add(keyUrl);
        const text = (item.text ?? "").trim();
        const status: "ok" | "thin" = text.length >= 500 ? "ok" : "thin";
        const page: CachedFetchedPage = {
          url: keyUrl,
          finalUrl: item.final_url ?? keyUrl,
          title: item.title ?? "",
          text,
          status,
          fetchedAt: now,
        };
        pageCache.set(keyUrl, page);
        resultMap.set(keyUrl, page);
        onPageResult?.(page, false);
      }

      for (const errItem of response.errors) {
        handledUrls.add(errItem.url);
        const page: CachedFetchedPage = {
          url: errItem.url,
          finalUrl: errItem.url,
          title: "",
          text: "",
          status: "failed",
          error: errItem.error,
          fetchedAt: now,
        };
        // Cache failed pages briefly? Only cache successful/thin pages for 30m,
        // or skip caching failed pages so transient failures can be retried.
        resultMap.set(errItem.url, page);
        onPageResult?.(page, false);
      }

      // Guard in case the API omitted a URL from both results and errors
      for (const requestedUrl of batch) {
        if (!handledUrls.has(requestedUrl)) {
          const page: CachedFetchedPage = {
            url: requestedUrl,
            finalUrl: requestedUrl,
            title: "",
            text: "",
            status: "failed",
            error: "no_response_for_url",
            fetchedAt: now,
          };
          resultMap.set(requestedUrl, page);
          onPageResult?.(page, false);
        }
      }
    })
  );

  return resultMap;
}
