import { Router, type IRouter } from "express";
import Firecrawl from "@mendable/firecrawl-js";
import JSZip from "jszip";
import * as cheerio from "cheerio";

const router: IRouter = Router();

function pickZipName(rawName: unknown, fallback: string): string {
  if (typeof rawName !== "string") return fallback;
  const cleaned = rawName
    .trim()
    .replace(/\.zip$/i, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 80);
  return cleaned ? `${cleaned}.zip` : fallback;
}

function safeFileName(url: string, index: number, ext: string): string {
  const cleaned = url
    .replace(/^https?:\/\//, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
  return `${String(index + 1).padStart(3, "0")}_${cleaned}.${ext}`;
}

router.post("/scrape", async (req, res) => {
  const apiKey = process.env["FIRECRAWL_API_KEY"];
  if (!apiKey) {
    res.status(500).json({ error: "Missing FIRECRAWL_API_KEY on server" });
    return;
  }

  const body = req.body as { urls?: unknown; filename?: unknown };
  const rawUrls = Array.isArray(body.urls) ? body.urls : [];
  const urls = rawUrls
    .filter((u): u is string => typeof u === "string")
    .map((u) => u.trim())
    .filter(Boolean);

  if (urls.length === 0) {
    res.status(400).json({ error: "Provide at least one URL" });
    return;
  }
  if (urls.length > 100) {
    res.status(400).json({ error: "Maximum 100 URLs per request" });
    return;
  }

  const firecrawl = new Firecrawl({ apiKey });

  try {
    const result = await firecrawl.batchScrape(urls, {
      formats: ["markdown"],
      onlyMainContent: true,
      maxConcurrency: 5,
    });

    if (!result || result.status !== "completed") {
      req.log.error({ result }, "Batch scrape did not complete");
      res.status(502).json({ error: "Scrape did not complete", details: result });
      return;
    }

    const pages = result.data || [];
    const zip = new JSZip();
    let saved = 0;

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i] as { metadata?: { sourceURL?: string }; markdown?: string };
      const sourceUrl = page?.metadata?.sourceURL || urls[i] || `url-${i + 1}`;
      const markdown = page?.markdown || "";
      if (!markdown.trim()) continue;
      const filename = safeFileName(sourceUrl, i, "md");
      const content = `<!-- Source: ${sourceUrl} -->\n\n${markdown}`;
      zip.file(filename, content);
      saved++;
    }

    if (saved === 0) {
      res.status(502).json({ error: "No markdown returned for the provided URLs" });
      return;
    }

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${pickZipName(body.filename, "markdown_" + stamp + ".zip")}"`,
    );
    res.setHeader("X-Pages-Saved", String(saved));
    res.send(buffer);
  } catch (err) {
    req.log.error({ err }, "Scrape failed");
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: "Scrape failed", message });
  }
});

router.post("/scrape-json", async (req, res) => {
  const apiKey = process.env["FIRECRAWL_API_KEY"];
  if (!apiKey) {
    res.status(500).json({ error: "Missing FIRECRAWL_API_KEY on server" });
    return;
  }

  const body = req.body as { urls?: unknown; filename?: unknown };
  const rawUrls = Array.isArray(body.urls) ? body.urls : [];
  const urls = rawUrls
    .filter((u): u is string => typeof u === "string")
    .map((u) => u.trim())
    .filter(Boolean);

  if (urls.length === 0) {
    res.status(400).json({ error: "Provide at least one URL" });
    return;
  }
  if (urls.length > 100) {
    res.status(400).json({ error: "Maximum 100 URLs per request" });
    return;
  }

  const firecrawl = new Firecrawl({ apiKey });

  try {
    const result = await firecrawl.batchScrape(urls, {
      formats: ["markdown", "links", "html"],
      onlyMainContent: true,
      maxConcurrency: 5,
    });

    if (!result || result.status !== "completed") {
      req.log.error({ result }, "Batch scrape did not complete");
      res.status(502).json({ error: "Scrape did not complete", details: result });
      return;
    }

    const pages = (result.data || []) as Array<{
      metadata?: { sourceURL?: string; title?: string; description?: string; statusCode?: number };
      markdown?: string;
      html?: string;
      links?: string[];
    }>;
    const zip = new JSZip();
    let saved = 0;

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i] || {};
      const sourceUrl = page?.metadata?.sourceURL || urls[i] || `url-${i + 1}`;

      const payload = {
        sourceUrl,
        scrapedAt: new Date().toISOString(),
        metadata: page.metadata ?? {},
        title: page.metadata?.title ?? null,
        description: page.metadata?.description ?? null,
        statusCode: page.metadata?.statusCode ?? null,
        links: page.links ?? [],
        markdown: page.markdown ?? "",
      };

      const filename = safeFileName(sourceUrl, i, "json");
      zip.file(filename, JSON.stringify(payload, null, 2));
      saved++;
    }

    if (saved === 0) {
      res.status(502).json({ error: "No data returned for the provided URLs" });
      return;
    }

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${pickZipName(body.filename, "json_" + stamp + ".zip")}"`,
    );
    res.setHeader("X-Pages-Saved", String(saved));
    res.send(buffer);
  } catch (err) {
    req.log.error({ err }, "Scrape (json) failed");
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: "Scrape failed", message });
  }
});

function extractJsonLdFromHtml(html: string): unknown[] {
  const $ = cheerio.load(html);
  const jsonld: unknown[] = [];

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
    } catch {
      jsonld.push({ _parseError: true, raw });
    }
  });

  return jsonld;
}

router.post("/scrape-schema", async (req, res) => {
  const apiKey = process.env["FIRECRAWL_API_KEY"];
  if (!apiKey) {
    res.status(500).json({ error: "Missing FIRECRAWL_API_KEY on server" });
    return;
  }

  const body = req.body as { urls?: unknown; filename?: unknown };
  const rawUrls = Array.isArray(body.urls) ? body.urls : [];
  const urls = rawUrls
    .filter((u): u is string => typeof u === "string")
    .map((u) => u.trim())
    .filter(Boolean);

  if (urls.length === 0) {
    res.status(400).json({ error: "Provide at least one URL" });
    return;
  }
  if (urls.length > 100) {
    res.status(400).json({ error: "Maximum 100 URLs per request" });
    return;
  }

  const firecrawl = new Firecrawl({ apiKey });

  try {
    const result = await firecrawl.batchScrape(urls, {
      formats: ["rawHtml"],
      onlyMainContent: false,
      maxConcurrency: 5,
    });

    if (!result || result.status !== "completed") {
      req.log.error({ result }, "Batch scrape did not complete");
      res.status(502).json({ error: "Scrape did not complete", details: result });
      return;
    }

    const pages = (result.data || []) as Array<{
      metadata?: { sourceURL?: string };
      rawHtml?: string;
    }>;
    const zip = new JSZip();
    let saved = 0;

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i] || {};
      const sourceUrl = page?.metadata?.sourceURL || urls[i] || `url-${i + 1}`;
      const rawHtml = page?.rawHtml || "";

      if (!rawHtml.trim()) continue;

      const jsonld = extractJsonLdFromHtml(rawHtml);
      const output = {
        url: sourceUrl,
        microdata: null,
        jsonld,
        graph: null,
      };

      const cleaned = sourceUrl
        .replace(/^https?:\/\//, "")
        .replace(/[^\w.-]+/g, "_")
        .replace(/_+/g, "_")
        .slice(0, 120);
      const filename = `${String(i + 1).padStart(3, "0")}_${cleaned}__SCHEMA.json`;
      zip.file(filename, JSON.stringify(output, null, 2));
      saved++;
    }

    if (saved === 0) {
      res.status(502).json({ error: "No HTML returned for the provided URLs" });
      return;
    }

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${pickZipName(body.filename, "schema_" + stamp + ".zip")}"`,
    );
    res.setHeader("X-Pages-Saved", String(saved));
    res.send(buffer);
  } catch (err) {
    req.log.error({ err }, "Scrape (schema) failed");
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: "Scrape failed", message });
  }
});

export default router;
