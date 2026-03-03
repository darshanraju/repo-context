import fs from "node:fs";
import path from "node:path";

export interface EnvVarService {
  name: string;
  type: "env-var";
  variable: string;
  source: string;
}

const SERVICE_URL_PATTERNS = [
  /_SERVICE_URL$/,
  /_API_BASE$/,
  /_API_URL$/,
  /_BASE_URL$/,
  /_ENDPOINT$/,
  /_HOST$/,
];

/**
 * Extract env var names from a line of text that match service URL patterns.
 */
function extractEnvVars(line: string): string[] {
  const matches: string[] = [];
  // Match word-character sequences that end with one of the known suffixes
  const varPattern = /\b([A-Z][A-Z0-9_]*(?:_SERVICE_URL|_API_BASE|_API_URL|_BASE_URL|_ENDPOINT|_HOST))\b/g;
  let match: RegExpExecArray | null;
  while ((match = varPattern.exec(line)) !== null) {
    matches.push(match[1]);
  }
  return matches;
}

/**
 * Derive a normalized service name from an environment variable name.
 * e.g., USER_SERVICE_URL -> 'user', PAYMENT_API_BASE -> 'payment'
 */
function extractServiceName(variable: string): string {
  const suffixes = [
    "_SERVICE_URL",
    "_API_BASE",
    "_API_URL",
    "_BASE_URL",
    "_ENDPOINT",
    "_HOST",
  ];

  let name = variable;
  for (const suffix of suffixes) {
    if (name.endsWith(suffix)) {
      name = name.slice(0, -suffix.length);
      break;
    }
  }

  return name.toLowerCase().replace(/_/g, "-");
}

/**
 * Scan specific env/config files for service URL environment variables.
 */
function scanEnvFiles(rootDir: string): EnvVarService[] {
  const envFileNames = [
    ".env",
    ".env.example",
    ".env.local",
    ".env.development",
    ".env.production",
    "docker-compose.yml",
    "docker-compose.yaml",
  ];

  const results: EnvVarService[] = [];

  for (const fileName of envFileNames) {
    const filePath = path.join(rootDir, fileName);
    if (!fs.existsSync(filePath)) continue;

    const content = fs.readFileSync(filePath, "utf-8");
    const lines = content.split("\n");

    for (const line of lines) {
      const vars = extractEnvVars(line);
      for (const variable of vars) {
        results.push({
          name: extractServiceName(variable),
          type: "env-var",
          variable,
          source: filePath,
        });
      }
    }
  }

  return results;
}

/**
 * Scan source files for references to environment variables matching service URL patterns.
 * Looks for process.env.*, os.environ[], and similar patterns.
 */
function scanSourceFiles(filePaths: string[]): EnvVarService[] {
  const results: EnvVarService[] = [];

  for (const filePath of filePaths) {
    // Only scan text-like source files
    const ext = path.extname(filePath).toLowerCase();
    const sourceExts = [
      ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
      ".py", ".rb", ".go", ".java", ".kt", ".rs",
      ".cs", ".php", ".yaml", ".yml", ".toml", ".ini",
      ".cfg", ".conf", ".sh", ".bash", ".zsh",
    ];
    if (!sourceExts.includes(ext)) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    const lines = content.split("\n");
    for (const line of lines) {
      const vars = extractEnvVars(line);
      for (const variable of vars) {
        results.push({
          name: extractServiceName(variable),
          type: "env-var",
          variable,
          source: filePath,
        });
      }
    }
  }

  return results;
}

/**
 * Detect environment variables that follow common service URL naming patterns.
 *
 * @param rootDir - The root directory of the project
 * @param scannedFiles - Array of absolute file paths from the file scanner
 * @returns Array of discovered services with type 'env-var'
 */
export function detectEnvVarServices(
  rootDir: string,
  scannedFiles: string[]
): EnvVarService[] {
  const envResults = scanEnvFiles(rootDir);
  const sourceResults = scanSourceFiles(scannedFiles);

  // Deduplicate by variable + source combination
  const seen = new Set<string>();
  const deduped: EnvVarService[] = [];

  for (const service of [...envResults, ...sourceResults]) {
    const key = `${service.variable}:${service.source}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(service);
    }
  }

  return deduped;
}
