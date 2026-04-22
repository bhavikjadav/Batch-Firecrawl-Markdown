import fs from "fs/promises";
import path from "path";
import axios from "axios";
import * as cheerio from "cheerio";

function safeFileName(url, index) {
  const cleaned = url
    .replace(/^https?:\/\//, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);

  return `${String(index + 1).padStart(3, "0")}_${cleaned}__SCHEMA.json`;
}

async function extractSchemaFromUrl(url) {
  const response = await axios.get(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; SchemaExtractor/1.0)"
    },
    timeout: 30000
  });

  const html = response.data;
  const $ = cheerio.load(html);

  const jsonld = [];
  const microdata = [];
  const graph = [];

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

  return {
    url,
    microdata,
    jsonld,
    graph
  };
}

async function main() {
  const raw = await fs.readFile("urls.txt", "utf8");
  const urls = raw
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);

  if (!urls.length) {
    throw new Error("urls.txt is empty");
  }

  await fs.mkdir("schema_output", { recursive: true });

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];

    try {
      console.log(`Processing: ${url}`);
      const schema = await extractSchemaFromUrl(url);

      const outputPath = path.join("schema_output", safeFileName(url, i));
      await fs.writeFile(outputPath, JSON.stringify(schema, null, 2), "utf8");

      console.log(`Saved: ${outputPath}`);
    } catch (error) {
      console.error(`Failed: ${url}`);
      console.error(error.message);

      const errorPath = path.join(
        "schema_output",
        `${String(i + 1).padStart(3, "0")}_ERROR.json`
      );

      await fs.writeFile(
        errorPath,
        JSON.stringify(
          {
            url,
            error: error.message
          },
          null,
          2
        ),
        "utf8"
      );
    }
  }

  console.log("Done.");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
