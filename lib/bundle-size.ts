// 26.2-01 (O22-12): pure parts of the JS weight measurement; scripts/phase26.2-bundle-size.mjs reads the files.
// No fs here, so the tests run on strings and numbers.

export type ChunkSize = { path: string; bytes: number; gzipBytes: number };
export type ChunkSummary = { totalBytes: number; totalGzip: number; count: number; top: ChunkSize[] };

/** The `src` of every `<script src="…">` of a page that the site serves itself (`/_next/…`), in order of appearance, once each. */
export function scriptSources(html: string): string[] {
  const found: string[] = [];
  for (const match of html.matchAll(/<script\b[^>]*?\bsrc=(?:"([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const src = match[1] ?? match[2] ?? "";
    if (src.startsWith("/_next/") && !found.includes(src)) found.push(src);
  }
  return found;
}

/** Totals in bytes and gzip bytes, the number of files and the ten largest by bytes. */
export function summarizeChunks(files: readonly ChunkSize[]): ChunkSummary {
  let totalBytes = 0;
  let totalGzip = 0;
  for (const file of files) {
    totalBytes += file.bytes;
    totalGzip += file.gzipBytes;
  }
  const top = [...files].sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path)).slice(0, 10);
  return { totalBytes, totalGzip, count: files.length, top };
}
