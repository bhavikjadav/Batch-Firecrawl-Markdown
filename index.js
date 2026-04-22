import fs from "fs/promises";
import path from "path";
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

  return `${String(index + 1).padStart(3, "0")}_${cleaned}.md`;
}

async function main() {
  if (!process.env.FIRECRAWL_API_KEY) {
    throw new Error("Missing FIRECRAWL_API_KEY in Replit Secrets");
  }

  const raw = await fs.readFile("urls.txt", "utf8");
  const urls = raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (!urls.length) {
    throw new Error("urls.txt is empty");
  }

  await fs.mkdir("markdown_output", { recursive: true });

  const result = await firecrawl.batchScrape(urls, {
    formats: ["markdown"],
    onlyMainContent: true,
    maxConcurrency: 5,
  });

  if (!result || result.status !== "completed") {
    console.error("Batch scrape did not complete:", result);
    process.exit(1);
  }

  const pages = result.data || [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const sourceUrl = page?.metadata?.sourceURL || urls[i];
    const markdown = page?.markdown || "";

    if (!markdown.trim()) {
      console.warn(`No markdown returned for: ${sourceUrl}`);
      continue;
    }

    const filePath = path.join("markdown_output", safeFileName(sourceUrl, i));
    const content = `<!-- Source: ${sourceUrl} -->\n\n${markdown}`;

    await fs.writeFile(filePath, content, "utf8");
    console.log(`Saved: ${filePath}`);
  }

  console.log(`Done. Saved ${pages.length} file(s).`);
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
