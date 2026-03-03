import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

export interface GraphqlService {
  name: string;
  type: "graphql";
  url: string;
  source: string;
}

export interface OpenapiService {
  name: string;
  type: "openapi";
  source: string;
}

export type GraphqlOpenapiService = GraphqlService | OpenapiService;

const SOURCE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rb", ".go", ".java", ".kt", ".rs",
  ".cs", ".php",
]);

const OPENAPI_FILENAMES = new Set([
  "openapi.yml",
  "openapi.yaml",
  "openapi.json",
  "swagger.yml",
  "swagger.yaml",
  "swagger.json",
]);

/**
 * Patterns that match GraphQL client usage with endpoint URLs.
 * Each captures the URL (group 1).
 */
const GRAPHQL_CLIENT_PATTERNS: RegExp[] = [
  // new ApolloClient({ uri: 'url' })
  /\bnew\s+ApolloClient\s*\(\s*\{[^}]*uri\s*:\s*['"]([^'"]+)['"]/g,
  // createHttpLink({ uri: 'url' })
  /\bcreateHttpLink\s*\(\s*\{[^}]*uri\s*:\s*['"]([^'"]+)['"]/g,
  // new HttpLink({ uri: 'url' })
  /\bnew\s+HttpLink\s*\(\s*\{[^}]*uri\s*:\s*['"]([^'"]+)['"]/g,
  // createClient({ url: 'url' }) — urql
  /\bcreateClient\s*\(\s*\{[^}]*url\s*:\s*['"]([^'"]+)['"]/g,
  // new Client({ url: 'url' }) — urql
  /\bnew\s+Client\s*\(\s*\{[^}]*url\s*:\s*['"]([^'"]+)['"]/g,
  // GraphQLClient('url') — graphql-request
  /\bnew\s+GraphQLClient\s*\(\s*['"]([^'"]+)['"]/g,
  // request('url', query) — graphql-request
  /\brequest\s*\(\s*['"]([^'"]+)['"]\s*,/g,
  // gql client fetch patterns
  /\bgraphql\s*\(\s*['"]([^'"]+)['"]/g,
];

/**
 * Patterns that detect GraphQL usage without a URL (indicates GraphQL dependency).
 */
const GRAPHQL_USAGE_PATTERNS: RegExp[] = [
  // gql`...` tagged template
  /\bgql\s*`/g,
  // useQuery, useMutation, useSubscription (React hooks)
  /\b(?:useQuery|useMutation|useSubscription)\s*[<(]/g,
];

/**
 * Extract a service name from a URL hostname.
 */
function extractServiceName(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname;
  } catch {
    return url;
  }
}

/**
 * Check if a URL looks like a GraphQL endpoint (not relative).
 */
function isAbsoluteUrl(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("https://");
}

/**
 * Detect GraphQL client usage in source files.
 */
function detectGraphql(scannedFiles: string[]): GraphqlService[] {
  const results: GraphqlService[] = [];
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

    // Check explicit GraphQL client patterns with URLs
    for (const pattern of GRAPHQL_CLIENT_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        const url = match[1];
        if (!isAbsoluteUrl(url)) continue;

        const key = `${url}:${filePath}`;
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          name: extractServiceName(url),
          type: "graphql",
          url,
          source: filePath,
        });
      }
    }
  }

  return results;
}

/**
 * Check if a file is an OpenAPI/Swagger spec file.
 */
function isOpenapiSpecFile(filePath: string): boolean {
  const basename = path.basename(filePath).toLowerCase();
  return OPENAPI_FILENAMES.has(basename);
}

/**
 * Extract service references from an OpenAPI/Swagger spec.
 * Looks at servers[].url, host field, and $ref external references.
 */
function extractOpenapiServices(
  filePath: string,
  content: string
): OpenapiService[] {
  const results: OpenapiService[] = [];
  const seen = new Set<string>();

  let spec: Record<string, unknown>;
  try {
    if (filePath.endsWith(".json")) {
      spec = JSON.parse(content) as Record<string, unknown>;
    } else {
      spec = parseYaml(content) as Record<string, unknown>;
    }
  } catch {
    return results;
  }

  if (!spec || typeof spec !== "object") return results;

  // Extract title as a service name
  const info = spec.info as Record<string, unknown> | undefined;
  const title = info?.title as string | undefined;
  if (title) {
    const name = title
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "");
    if (name) {
      const key = `${name}:${filePath}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ name, type: "openapi", source: filePath });
      }
    }
  }

  // Extract servers[].url (OpenAPI 3.x)
  const servers = spec.servers as Array<{ url?: string }> | undefined;
  if (Array.isArray(servers)) {
    for (const server of servers) {
      if (server.url && typeof server.url === "string" && isAbsoluteUrl(server.url)) {
        const name = extractServiceName(server.url);
        const key = `${name}:${filePath}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ name, type: "openapi", source: filePath });
        }
      }
    }
  }

  // Extract host field (Swagger 2.x)
  const host = spec.host as string | undefined;
  if (host && typeof host === "string") {
    const name = host.split(":")[0];
    const key = `${name}:${filePath}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({ name, type: "openapi", source: filePath });
    }
  }

  // Extract $ref external references
  const refs = findExternalRefs(spec);
  for (const ref of refs) {
    const key = `${ref}:${filePath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ name: ref, type: "openapi", source: filePath });
  }

  return results;
}

/**
 * Recursively find $ref values that point to external specs (URLs or files).
 */
function findExternalRefs(obj: unknown): string[] {
  const refs: string[] = [];

  function walk(current: unknown): void {
    if (!current || typeof current !== "object") return;

    if (Array.isArray(current)) {
      for (const item of current) {
        walk(item);
      }
      return;
    }

    const record = current as Record<string, unknown>;
    const ref = record["$ref"];
    if (typeof ref === "string" && isExternalRef(ref)) {
      refs.push(extractRefServiceName(ref));
    }

    for (const value of Object.values(record)) {
      walk(value);
    }
  }

  walk(obj);
  return refs;
}

/**
 * Check if a $ref is external (URL or file path, not internal #/ ref).
 */
function isExternalRef(ref: string): boolean {
  // Internal refs start with #
  if (ref.startsWith("#")) return false;
  return true;
}

/**
 * Extract a service name from an external $ref.
 * e.g., "https://api.example.com/specs/users.yaml" -> "api.example.com"
 * e.g., "./user-service.yaml#/components/schemas/User" -> "user-service"
 */
function extractRefServiceName(ref: string): string {
  // Strip fragment (e.g., #/components/schemas/User)
  const refWithoutFragment = ref.split("#")[0];

  if (isAbsoluteUrl(refWithoutFragment)) {
    return extractServiceName(refWithoutFragment);
  }
  // File-based ref: extract basename without extension
  const basename = path.basename(refWithoutFragment).replace(/\.(ya?ml|json)$/i, "");
  return basename.toLowerCase().replace(/[_\s]/g, "-");
}

/**
 * Scan for OpenAPI/Swagger spec files.
 */
function detectOpenapi(scannedFiles: string[]): OpenapiService[] {
  const results: OpenapiService[] = [];

  for (const filePath of scannedFiles) {
    if (!isOpenapiSpecFile(filePath)) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    results.push(...extractOpenapiServices(filePath, content));
  }

  return results;
}

/**
 * Detect GraphQL endpoint usage and OpenAPI spec references.
 *
 * @param scannedFiles - Array of absolute file paths from the file scanner
 * @returns Array of discovered services with type 'graphql' or 'openapi'
 */
export function detectGraphqlOpenapiServices(
  scannedFiles: string[]
): GraphqlOpenapiService[] {
  const graphqlResults = detectGraphql(scannedFiles);
  const openapiResults = detectOpenapi(scannedFiles);

  // Deduplicate across both result sets
  const seen = new Set<string>();
  const deduped: GraphqlOpenapiService[] = [];

  for (const service of [...graphqlResults, ...openapiResults]) {
    const key = `${service.type}:${service.name}:${service.source}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(service);
    }
  }

  return deduped;
}
