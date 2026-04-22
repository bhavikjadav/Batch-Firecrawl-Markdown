import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Download, Loader2, FileText, AlertCircle, FileJson } from "lucide-react";

const PLACEHOLDER = `https://example.com/
https://another-site.com/about
https://third-site.com/`;

type Mode = "markdown" | "json";

export default function Home() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState<Mode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ count: number; filename: string } | null>(null);

  const urls = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  async function handleDownload(mode: Mode) {
    setError(null);
    setSuccess(null);

    if (urls.length === 0) {
      setError("Please paste at least one URL.");
      return;
    }

    setLoading(mode);
    try {
      const apiBase = import.meta.env.BASE_URL.replace(/\/$/, "");
      const endpoint = mode === "markdown" ? "/api/scrape" : "/api/scrape-json";
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });

      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const data = await res.json();
          if (data?.error) message = data.error;
        } catch {
          // ignore json parse failure
        }
        throw new Error(message);
      }

      const saved = Number(res.headers.get("X-Pages-Saved") || "0");
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = /filename="?([^"]+)"?/.exec(disposition);
      const filename = match?.[1] || "markdown.zip";

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setSuccess({ count: saved, filename });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="min-h-screen w-full bg-background py-12 px-4">
      <div className="max-w-3xl mx-auto">
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-2">
            <FileText className="h-6 w-6 text-primary" />
            <h1 className="text-3xl font-bold tracking-tight">Markdown Scraper</h1>
          </div>
          <p className="text-muted-foreground">
            Paste a list of URLs (one per line). We'll scrape each page and bundle the
            markdown into a single zip file for you to download.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>URLs to scrape</CardTitle>
            <CardDescription>
              {urls.length === 0
                ? "One URL per line. Up to 100 at a time."
                : `${urls.length} URL${urls.length === 1 ? "" : "s"} ready to scrape.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={PLACEHOLDER}
              className="min-h-[260px] font-mono text-sm"
              disabled={loading}
            />

            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Couldn't generate file</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert>
                <FileText className="h-4 w-4" />
                <AlertTitle>Downloaded {success.filename}</AlertTitle>
                <AlertDescription>
                  Saved {success.count} markdown file{success.count === 1 ? "" : "s"} into the zip.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                onClick={() => handleDownload("markdown")}
                disabled={loading !== null || urls.length === 0}
                size="lg"
              >
                {loading === "markdown" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Scraping {urls.length} page{urls.length === 1 ? "" : "s"}...
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    Download markdown
                  </>
                )}
              </Button>
              <Button
                onClick={() => handleDownload("json")}
                disabled={loading !== null || urls.length === 0}
                size="lg"
                variant="secondary"
              >
                {loading === "json" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Building JSON...
                  </>
                ) : (
                  <>
                    <FileJson className="h-4 w-4" />
                    Download JSON
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground mt-4 text-center">
          Powered by Firecrawl. Scraping can take 30-90 seconds depending on the number of pages.
        </p>
      </div>
    </div>
  );
}
