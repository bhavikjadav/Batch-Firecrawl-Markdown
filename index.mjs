import fs from "fs/promises";
import path from "path";
import * as cheerio from "cheerio";
import Firecrawl from "@mendable/firecrawl-js";

const firecrawl = new Firecrawl({
  apiKey: process.env.FIRECRAWL_API_KEY,
});

function safeFileName(url, index) {
  const cleaned = url
    .replace(/^https?:\/\//, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);

  return `${String(index + 1).padStart(3, "0")}_${cleaned}__SCHEMA.json`;
}

function extractJsonLdFromHtml(html) {
  const $ = cheerio.load(html);
  const jsonld = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html()?.trim();
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw);

      if (Array.isArray(parsed)) {
        jsonld.push(...parsed);
      } else {
        jsonld.push(parsed);
      }
    } catch (err) {
      // Keep broken blocks visible so you can inspect them
      jsonld.push({
        _parseError: true,
        raw
      });
    }
  });

  return jsonld;
}

async function main() {
  if (!process.env.FIRECRAWL_API_KEY) {
    throw new Error("Missing FIRECRAWL_API_KEY in Replit Secrets");
  }

  const raw = await fs.readFile("urls.txt", "utf8");
  const urls = raw
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);

  if (!urls.length) {
    throw new Error("urls.txt is empty");
  }

  await fs.mkdir("schema_output", { recursive: true });

  const result = await firecrawl.batchScrape(urls, {
    formats: ["rawHtml"],
    onlyMainContent: false,
    maxConcurrency: 5
  });

  if (!result || result.status !== "completed") {
    console.error("Batch scrape failed or did not complete:", result);
    process.exit(1);
  }

  const pages = result.data || [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const sourceUrl = page?.metadata?.sourceURL || urls[i];
    const rawHtml = page?.rawHtml || "";

    if (!rawHtml.trim()) {
      console.warn(`No rawHtml returned for: ${sourceUrl}`);
      continue;
    }

    const jsonld = extractJsonLdFromHtml(rawHtml);

    const output = {
      microdata: null,
      jsonld,
      graph: null
    };

    const outputPath = path.join("schema_output", safeFileName(sourceUrl, i));
    await fs.writeFile(outputPath, JSON.stringify(output, null, 2), "utf8");

    console.log(`Saved: ${outputPath}`);
  }

  console.log("Done. Schema files saved in /schema_output");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
