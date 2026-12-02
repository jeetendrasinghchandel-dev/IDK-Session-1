# Opportunity Radar

**Opportunity Radar** is a full-stack Next.js web application that helps Indian college students discover **currently open** internships, hackathons, competitions, scholarships, fellowships, and open-source programs matched to their profile using live web data.

## What It Does

1. **Understands your intent (Gemini):** Extracts your target categories, 5–8 keywords, skills, academic year/level, location preference, and 5 tailored India-focused search queries.
2. **Searches & gathers live pages (TinyFish Search + Fetch):** Searches 20 trusted Indian & global opportunity platforms plus an open-web search, triages promising opportunity URLs, and fetches clean Markdown page text in batches of up to 10 (with a 30-minute in-memory cache and max 4 concurrent TinyFish calls).
3. **Extracts & matches open opportunities (Gemini):** Reads up to 20,000 characters per fetched page, extracts only currently open or upcoming opportunities with evidence quotes, and scores profile fit from 1–10.
4. **Validates & ranks deterministically:** Drops any item whose `deadline_iso` is before today (never showing expired items as a fallback), deduplicates across sources, ranks by fit score and nearest deadline, and streams progress to the UI over Server-Sent Events (SSE).

All TinyFish and Gemini API calls run exclusively on the server (`app/api/radar/route.ts` and `lib/`). API keys are never sent to the browser.

---

## Setup in 4 Steps

### 1. Install dependencies

```bash
npm install
```

### 2. Add your API keys to `.env.local`

Copy `.env.example` to `.env.local` and fill in your two keys:

```bash
cp .env.example .env.local
```

```env
TINYFISH_API_KEY=your_tinyfish_api_key_here
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.8-flash
```

### 3. Test all 20 trusted sources

Verify your TinyFish API key and see how each source responds right now:

```bash
npm run test:sources
```

This prints a table showing each source's name, category, status (`ok`, `thin`, or `failed`), character count returned, and the first 120 characters of extracted text.

### 4. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## How to Add or Remove Sources

All 20 trusted sources live in [`config/sources.ts`](config/sources.ts). Each entry follows:

```ts
{
  name: "Devfolio",
  url: "https://devfolio.co/hackathons",
  domain: "devfolio.co",
  category: "Hackathons", // Internships | Hackathons | Competitions | Scholarships | Fellowships | Open Source
  jsHeavy: false,
}
```

- **To add a source:** Append an object to `TRUSTED_SOURCES` in `config/sources.ts`. Both the search domain filter (`include_domains`) and the direct listing fetcher pick it up automatically.
- **To remove a source:** Delete or comment out its entry in `TRUSTED_SOURCES`.

---

## Note on JavaScript-Heavy (`jsHeavy`) Sources

Sources marked `jsHeavy: true` in `config/sources.ts` (such as **Hack2skill**, **DoraHacks**, **Unstop**, **Kaggle**, and **Buddy4Study**) rely heavily on client-side rendering, infinite scroll, or interactive filters. While TinyFish Fetch renders pages with headless Chromium, some `jsHeavy` listing pages may still return thin text (`< 500` characters) or fewer items than visible in an interactive session. Those sources are ideal candidates for integrating the **TinyFish Agent API** (`agent.tinyfish.ai`) in a future version to click, scroll, or filter live listings automatically.
