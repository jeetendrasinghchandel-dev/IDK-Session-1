import type { OpportunityCategory } from "@/config/sources";

export type OpportunityType =
  | "Internship"
  | "Hackathon"
  | "Competition"
  | "Scholarship"
  | "Fellowship"
  | "Open Source";

export type OpportunityMode = "Online" | "In-person" | "Hybrid" | "Remote" | "Unknown";

export type SourceStatusState = "ok" | "thin" | "failed" | "unused";

export interface SourceStatus {
  name: string;
  url: string;
  domain: string;
  category: OpportunityCategory;
  jsHeavy: boolean;
  status: SourceStatusState;
  opportunitiesFound: number;
  chars?: number;
}

export interface UnderstoodQuery {
  categories: OpportunityCategory[];
  keywords: string[];
  skills: string[];
  level: string;
  location_preference: string;
  search_queries: string[];
}

export interface TriagedUrl {
  url: string;
  reason: string;
}

export interface ExtractedOpportunity {
  title: string;
  organization: string;
  type: OpportunityType;
  mode: OpportunityMode;
  location: string;
  deadline_text: string;
  deadline_iso: string | null;
  eligibility: string;
  stipend_or_prize: string | null;
  link: string;
  evidence: string;
  keyword_matches: string[];
  fit_score: number;
  why_it_fits: string;
}

export interface OpportunityResult extends ExtractedOpportunity {
  id: string;
  source_name: string;
  source_url: string;
}

export type PipelineStepId =
  | "understand"
  | "search"
  | "read"
  | "match"
  | "done";

export interface PagePillUpdate {
  url: string;
  label: string;
  status: "reading" | "ok" | "thin" | "failed";
  chars?: number;
}

export type RadarSSEEvent =
  | {
      type: "step";
      step: PipelineStepId;
      message: string;
    }
  | {
      type: "understood";
      data: UnderstoodQuery;
    }
  | {
      type: "page";
      page: PagePillUpdate;
    }
  | {
      type: "complete";
      opportunities: OpportunityResult[];
      sources: SourceStatus[];
      stats: {
        searchResultsCount: number;
        triagedCount: number;
        pagesFetched: number;
        extractedRawCount: number;
        droppedExpiredCount: number;
      };
    }
  | {
      type: "error";
      message: string;
    };

export interface RadarRequestBody {
  lookingFor: string;
  profile: string;
  categories?: ("All" | OpportunityCategory)[];
}
