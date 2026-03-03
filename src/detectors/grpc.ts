import fs from "node:fs";
import path from "node:path";

export interface GrpcService {
  name: string;
  type: "grpc";
  source: string;
}

const SOURCE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rb", ".go", ".java", ".kt", ".rs",
  ".cs", ".php",
]);

/**
 * Patterns that match gRPC client instantiations.
 * Captures the service name prefix (group 1).
 * e.g., new UserServiceClient() -> 'User'
 */
const GRPC_CLIENT_PATTERNS: RegExp[] = [
  // new XxxServiceClient(...) or new XxxClient(...)
  /\bnew\s+([A-Z][a-zA-Z0-9]*)ServiceClient\s*\(/g,
  /\bnew\s+([A-Z][a-zA-Z0-9]*)Client\s*\(/g,
  // Python: stub = XxxServiceStub(channel)
  /\b([A-Z][a-zA-Z0-9]*)ServiceStub\s*\(/g,
  // Go: pb.NewXxxServiceClient(conn)
  /\bNew([A-Z][a-zA-Z0-9]*)ServiceClient\s*\(/g,
  // Go: pb.NewXxxClient(conn)
  /\bNew([A-Z][a-zA-Z0-9]*)Client\s*\(/g,
];

/**
 * Pattern for proto import statements.
 * Matches: import "path/to/service.proto";
 * Also matches: import public "path/to/service.proto";
 */
const PROTO_IMPORT_PATTERN = /^\s*import\s+(?:public\s+)?["']([^"']+\.proto)["']\s*;/gm;

/**
 * Pattern for proto package names.
 * Matches: package foo.bar.baz;
 */
const PROTO_PACKAGE_PATTERN = /^\s*package\s+([\w.]+)\s*;/m;

/**
 * Pattern for proto service definitions.
 * Matches: service UserService { ... }
 */
const PROTO_SERVICE_PATTERN = /^\s*service\s+(\w+)\s*\{/gm;

/**
 * Normalize a PascalCase or camelCase service name to lowercase-hyphenated.
 * e.g., UserService -> user, PaymentGateway -> payment-gateway
 */
function normalizeServiceName(name: string): string {
  // Remove common suffixes (case-insensitive)
  let cleaned = name
    .replace(/[_-]?Service$/i, "")
    .replace(/[_-]?Stub$/i, "")
    .replace(/[_-]?Client$/i, "");

  if (cleaned.length === 0) cleaned = name;

  // Convert PascalCase/camelCase to hyphenated lowercase
  return cleaned
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/_/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

/**
 * Scan .proto files for service definitions and imports.
 */
function scanProtoFiles(scannedFiles: string[]): GrpcService[] {
  const results: GrpcService[] = [];
  const seen = new Set<string>();

  for (const filePath of scannedFiles) {
    if (!filePath.endsWith(".proto")) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    // Extract service definitions
    PROTO_SERVICE_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PROTO_SERVICE_PATTERN.exec(content)) !== null) {
      const serviceName = normalizeServiceName(match[1]);
      const key = `${serviceName}:${filePath}`;
      if (seen.has(key)) continue;
      seen.add(key);

      results.push({
        name: serviceName,
        type: "grpc",
        source: filePath,
      });
    }

    // Extract package name as a fallback service identifier
    const pkgMatch = PROTO_PACKAGE_PATTERN.exec(content);
    if (pkgMatch) {
      // Use the last segment of the package name
      const parts = pkgMatch[1].split(".");
      const pkgName = parts[parts.length - 1].toLowerCase();
      const key = `${pkgName}:${filePath}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({
          name: pkgName,
          type: "grpc",
          source: filePath,
        });
      }
    }

    // Extract imported proto files
    PROTO_IMPORT_PATTERN.lastIndex = 0;
    while ((match = PROTO_IMPORT_PATTERN.exec(content)) !== null) {
      const importPath = match[1];
      // Extract service name from the proto filename
      const basename = path.basename(importPath, ".proto");
      const serviceName = normalizeServiceName(basename);
      const key = `${serviceName}:${filePath}`;
      if (seen.has(key)) continue;
      seen.add(key);

      results.push({
        name: serviceName,
        type: "grpc",
        source: filePath,
      });
    }
  }

  return results;
}

/**
 * Scan source files for gRPC client instantiations.
 */
function scanSourceFiles(scannedFiles: string[]): GrpcService[] {
  const results: GrpcService[] = [];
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

    for (const pattern of GRPC_CLIENT_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        const serviceName = normalizeServiceName(match[1]);
        const key = `${serviceName}:${filePath}`;
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          name: serviceName,
          type: "grpc",
          source: filePath,
        });
      }
    }
  }

  return results;
}

/**
 * Detect gRPC service dependencies from proto file imports and client instantiations.
 *
 * @param scannedFiles - Array of absolute file paths from the file scanner
 * @returns Array of discovered services with type 'grpc'
 */
export function detectGrpcServices(scannedFiles: string[]): GrpcService[] {
  const protoResults = scanProtoFiles(scannedFiles);
  const sourceResults = scanSourceFiles(scannedFiles);

  // Deduplicate across both result sets
  const seen = new Set<string>();
  const deduped: GrpcService[] = [];

  for (const service of [...protoResults, ...sourceResults]) {
    const key = `${service.name}:${service.source}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(service);
    }
  }

  return deduped;
}
