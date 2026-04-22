import { Router, type IRouter } from "express";
import Firecrawl from "@mendable/firecrawl-js";
import JSZip from "jszip";

const router: IRouter = Router();

function safeFileName(url: string, index: number): string {
  const cleaned = url
    .replace(/^https?:\/\//, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
  return `${String(index + 1).padStart(3, "0")}_${cleaned}.md`;
}

router.post("/scrape", async (req, res) => {
  const apiKey = process.env["FIRECRAWL_API_KEY"];
  if (!apiKey) {
    res.status(500).json({ error: "Missing FIRECRAWL_API_KEY on server" });
    return;
  }

  const body = req.body as { urls?: unknown };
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
      const filename = safeFileName(sourceUrl, i);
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
      `attachment; filename="markdown_${stamp}.zip"`,
    );
    res.setHeader("X-Pages-Saved", String(saved));
    res.send(buffer);
  } catch (err) {
    req.log.error({ err }, "Scrape failed");
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: "Scrape failed", message });
  }
});

export default router;
