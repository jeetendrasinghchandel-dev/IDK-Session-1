import dotenv from "dotenv";
import path from "path";
import { TRUSTED_SOURCES } from "../config/sources";
import { fetchTinyFishBatch } from "../lib/tinyfish";

// Load .env.local first, then .env
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

interface SourceTestRow {
  Name: string;
  Category: string;
  Status: string;
  Chars: number;
  Preview: string;
}

async function main() {
  if (
    !process.env.TINYFISH_API_KEY ||
    process.env.TINYFISH_API_KEY === "your_tinyfish_api_key_here"
  ) {
    console.error(
      "Missing TINYFISH_API_KEY. Copy .env.example to .env.local and add your key."
    );
    process.exit(1);
  }

  console.log(
    `\nTesting ${TRUSTED_SOURCES.length} trusted sources via TinyFish Fetch...\n`
  );

  const batches: (typeof TRUSTED_SOURCES)[] = [];
  for (let i = 0; i < TRUSTED_SOURCES.length; i += 10) {
    batches.push(TRUSTED_SOURCES.slice(i, i + 10));
  }

  const rows: SourceTestRow[] = [];

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    console.log(
      `Fetching batch ${i + 1}/${batches.length} (${batch.length} URLs)...`
    );

    const response = await fetchTinyFishBatch(batch.map((s) => s.url));
    const resultByUrl = new Map(response.results.map((r) => [r.url, r]));
    const errorByUrl = new Map(response.errors.map((e) => [e.url, e]));

    for (const src of batch) {
      const result = resultByUrl.get(src.url);
      const error = errorByUrl.get(src.url);

      if (error || !result) {
        rows.push({
          Name: src.name,
          Category: src.category,
          Status: `failed${error ? ` (${error.error})` : ""}`,
          Chars: 0,
          Preview: "",
        });
        continue;
      }

      const cleanText = (result.text ?? "").replace(/\s+/g, " ").trim();
      const chars = (result.text ?? "").length;
      const status = chars >= 500 ? "ok" : "thin";

      rows.push({
        Name: src.name,
        Category: src.category,
        Status: status,
        Chars: chars,
        Preview: cleanText.slice(0, 120),
      });
    }
  }

  console.log("\n=== Source Fetch Results ===");
  console.table(rows);

  const okCount = rows.filter((r) => r.Status === "ok").length;
  const thinCount = rows.filter((r) => r.Status === "thin").length;
  const failedCount = rows.filter((r) => r.Status.startsWith("failed")).length;

  console.log(
    `Summary: ${okCount} ok, ${thinCount} thin (<500 chars), ${failedCount} failed out of ${rows.length} sources.\n`
  );
}

main().catch((err) => {
  console.error("Source test failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
