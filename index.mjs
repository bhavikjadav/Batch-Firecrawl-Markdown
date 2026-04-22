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

  return `${String(index + 1).padStart(3, "0")}_${cleaned}__SCHEMA_DETAILED.json`;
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
      jsonld.push({
        _parseError: true,
        raw
      });
    }
  });

  return jsonld;
}

function normalizeToEntities(jsonldArray) {
  const entities = [];

  for (const item of jsonldArray) {
    if (item && typeof item === "object") {
      if (Array.isArray(item["@graph"])) {
        for (const graphItem of item["@graph"]) {
          entities.push(graphItem);
        }
      } else {
        entities.push(item);
      }
    }
  }

  return entities;
}

function flattenValue(value) {
  if (Array.isArray(value)) {
    return value.map(flattenValue);
  }

  if (value && typeof value === "object") {
    const result = {};
    for (const [k, v] of Object.entries(value)) {
      result[k] = flattenValue(v);
    }
    return result;
  }

  return value;
}

function formatEntitiesForSeoStyle(entities) {
  return entities.map((entity) => {
    const formatted = {};

    for (const [key, value] of Object.entries(entity)) {
      formatted[key] = flattenValue(value);
    }

    return formatted;
  });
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
    formats: ["html", "rawHtml"],
    onlyMainContent: false,
    maxConcurrency: 3,
    timeout: 120000
  });

  if (!result || result.status !== "completed") {
    console.error("Batch scrape failed:", JSON.stringify(result, null, 2));
    process.exit(1);
  }

  const pages = result.data || [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const sourceUrl = page?.metadata?.sourceURL || urls[i];
    const html = page?.rawHtml || page?.html || "";

    if (!html.trim()) {
      console.warn(`No HTML returned for: ${sourceUrl}`);
      continue;
    }

    const jsonld = extractJsonLdFromHtml(html);
    const entities = normalizeToEntities(jsonld);
    const detailedSchema = formatEntitiesForSeoStyle(entities);

    const output = {
      url: sourceUrl,
      total_entities: detailedSchema.length,
      schema_entities: detailedSchema
    };

    const outputPath = path.join("schema_output", safeFileName(sourceUrl, i));
    await fs.writeFile(outputPath, JSON.stringify(output, null, 2), "utf8");

    console.log(`Saved: ${outputPath}`);
  }

  console.log("Done.");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
