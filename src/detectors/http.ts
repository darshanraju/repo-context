import fs from "node:fs";
import path from "node:path";

export interface HttpService {
  name: string;
  type: "http";
  url: string;
  source: string;
}

const SOURCE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rb", ".go", ".java", ".kt", ".rs",
  ".cs", ".php", ".sh", ".bash", ".zsh",
]);

/**
 * Patterns that match HTTP client calls with a URL argument.
 * Each pattern captures the URL string (group 1).
 */
const HTTP_CALL_PATTERNS: RegExp[] = [
  // fetch('url') or fetch("url")
  /\bfetch\(\s*['"]([^'"]+)['"]/g,
  // axios.get/post/put/delete/patch/request('url')
  /\baxios\.(?:get|post|put|delete|patch|request|head|options)\(\s*['"]([^'"]+)['"]/g,
  // axios('url')
  /\baxios\(\s*['"]([^'"]+)['"]/g,
  // got('url')
  /\bgot\(\s*['"]([^'"]+)['"]/g,
  // got.get/post/put/delete('url')
  /\bgot\.(?:get|post|put|delete|patch|head)\(\s*['"]([^'"]+)['"]/g,
  // superagent.get/post/put/delete('url')
  /\bsuperagent\.(?:get|post|put|delete|patch|head)\(\s*['"]([^'"]+)['"]/g,
  // http.get/request('url')
  /\bhttp\.(?:get|request|post|put|delete)\(\s*['"]([^'"]+)['"]/g,
  // https.get/request('url')
  /\bhttps\.(?:get|request|post|put|delete)\(\s*['"]([^'"]+)['"]/g,
  // requests.get/post/put/delete('url') — Python
  /\brequests\.(?:get|post|put|delete|patch|head|options)\(\s*['"]([^'"]+)['"]/g,
];

/**
 * Patterns for URL strings in template literals.
 * Matches `https://host/...${...}...`
 */
const TEMPLATE_URL_PATTERN =
  /`(https?:\/\/[^`]*)`/g;

/**
 * Patterns for env var URL construction.
 * e.g., process.env.USER_SERVICE_URL + '/path'
 * or `${process.env.PAYMENT_API_BASE}/path`
 */
const ENV_URL_PATTERNS: RegExp[] = [
  // process.env.VAR + '/path'
  /\b(process\.env\.([A-Z][A-Z0-9_]*))\s*\+\s*['"][^'"]*['"]/g,
  // `${process.env.VAR}/path`
  /\$\{(process\.env\.([A-Z][A-Z0-9_]*))\}[^`]*/g,
];

/**
 * Check if a URL is external (not relative/internal).
 */
function isExternalUrl(url: string): boolean {
  // Relative paths
  if (url.startsWith("/") || url.startsWith("./") || url.startsWith("../")) {
    return false;
  }
  // Must start with http:// or https:// or contain a dot (hostname)
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return true;
  }
  return false;
}

/**
 * Extract a service name from a URL.
 * e.g., https://user-service.example.com/api/users -> 'user-service.example.com'
 */
function extractServiceName(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname;
  } catch {
    // For env var references or partial URLs, use the full string
    return url;
  }
}

/**
 * Clean template literal URLs by removing ${...} interpolations.
 */
function cleanTemplateUrl(url: string): string {
  return url.replace(/\$\{[^}]*\}/g, "");
}

/**
 * Detect HTTP calls to external services in source code.
 *
 * @param scannedFiles - Array of absolute file paths from the file scanner
 * @returns Array of discovered services with type 'http'
 */
export function detectHttpServices(scannedFiles: string[]): HttpService[] {
  const results: HttpService[] = [];
  const seen = new Set<string>();

  for (const filePath of scannedFiles) {
    const ext = path.extname(filePath).toLowerCase();
    if (!SOURCE_EXTS.has(ext)) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    // Check HTTP client call patterns
    for (const pattern of HTTP_CALL_PATTERNS) {
      // Reset lastIndex for global regex
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        const url = match[1];
        if (!isExternalUrl(url)) continue;

        const key = `${url}:${filePath}`;
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          name: extractServiceName(url),
          type: "http",
          url,
          source: filePath,
        });
      }
    }

    // Check template literal URLs
    TEMPLATE_URL_PATTERN.lastIndex = 0;
    let tmplMatch: RegExpExecArray | null;
    while ((tmplMatch = TEMPLATE_URL_PATTERN.exec(content)) !== null) {
      const rawUrl = tmplMatch[1];
      const cleanedUrl = cleanTemplateUrl(rawUrl);

      if (!isExternalUrl(cleanedUrl)) continue;

      // Check if this URL was already captured by HTTP_CALL_PATTERNS
      const key = `${cleanedUrl}:${filePath}`;
      if (seen.has(key)) continue;

      // Also check if the raw template URL was captured
      const rawKey = `${rawUrl}:${filePath}`;
      if (seen.has(rawKey)) continue;
      seen.add(key);

      results.push({
        name: extractServiceName(cleanedUrl),
        type: "http",
        url: cleanedUrl,
        source: filePath,
      });
    }

    // Check env var URL construction patterns
    for (const pattern of ENV_URL_PATTERNS) {
      pattern.lastIndex = 0;
      let envMatch: RegExpExecArray | null;
      while ((envMatch = pattern.exec(content)) !== null) {
        const envRef = envMatch[1];
        const key = `${envRef}:${filePath}`;
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          name: envRef,
          type: "http",
          url: envRef,
          source: filePath,
        });
      }
    }
  }

  return results;
}
