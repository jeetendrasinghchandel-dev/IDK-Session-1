import type { OpportunityResult } from "@/lib/types";

function normalizeKeyPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function infoRichnessScore(item: OpportunityResult): number {
  let score = 0;
  if (item.deadline_iso) score += 4;
  if (item.stipend_or_prize) score += 3;
  if (item.eligibility && item.eligibility.length > 12) score += 2;
  if (item.evidence && item.evidence.length > 10) score += 2;
  if (item.link !== item.source_url) score += 2;
  score += Math.min(3, item.keyword_matches.length);
  score += item.fit_score * 0.1;
  return score;
}

export interface ValidationOutcome {
  opportunities: OpportunityResult[];
  droppedExpired: Array<{ title: string; deadline_iso: string; source: string }>;
}

export function validateDedupeAndRank(
  rawItems: OpportunityResult[],
  todayIso: string,
  maxResults = 30
): ValidationOutcome {
  const droppedExpired: Array<{ title: string; deadline_iso: string; source: string }> = [];
  const validItems: OpportunityResult[] = [];

  for (const item of rawItems) {
    if (!item.title) continue;

    if (item.deadline_iso) {
      // String comparison works cleanly for YYYY-MM-DD
      if (item.deadline_iso < todayIso) {
        droppedExpired.push({
          title: item.title,
          deadline_iso: item.deadline_iso,
          source: item.source_name,
        });
        continue;
      }
    }

    const normalizedItem: OpportunityResult = {
      ...item,
      deadline_text: item.deadline_iso
        ? item.deadline_text
        : "Deadline not listed - check link",
    };
    validItems.push(normalizedItem);
  }

  // Dedupe by normalized title + organization (keep the one with more info)
  const dedupedMap = new Map<string, OpportunityResult>();
  for (const item of validItems) {
    const key = `${normalizeKeyPart(item.title)}::${normalizeKeyPart(item.organization)}`;
    const existing = dedupedMap.get(key);
    if (!existing) {
      dedupedMap.set(key, item);
    } else if (infoRichnessScore(item) > infoRichnessScore(existing)) {
      dedupedMap.set(key, item);
    }
  }

  const deduped = Array.from(dedupedMap.values());

  // Sort by fit_score desc, then nearest deadline asc (nulls last)
  deduped.sort((a, b) => {
    if (b.fit_score !== a.fit_score) {
      return b.fit_score - a.fit_score;
    }
    if (a.deadline_iso && b.deadline_iso) {
      return a.deadline_iso.localeCompare(b.deadline_iso);
    }
    if (a.deadline_iso && !b.deadline_iso) return -1;
    if (!a.deadline_iso && b.deadline_iso) return 1;
    return 0;
  });

  return {
    opportunities: deduped.slice(0, maxResults),
    droppedExpired,
  };
}
