import * as fs from "node:fs";
import * as path from "node:path";
import { readManifest } from "./scan.js";
import type { Manifest, DetailedServiceEntry } from "../manifest.js";

export interface ServiceCheck {
  name: string;
  status: "ok" | "fail";
  issues: string[];
  warnings: string[];
}

export interface DoctorReport {
  checks: ServiceCheck[];
  allPassed: boolean;
}

/**
 * Validate that a mapped service path exists and is a directory.
 */
export function checkServicePath(name: string, servicePath: string): ServiceCheck {
  const issues: string[] = [];

  if (!servicePath) {
    issues.push("path is empty");
  } else if (!fs.existsSync(servicePath)) {
    issues.push(`path does not exist: ${servicePath}`);
  } else {
    const stat = fs.statSync(servicePath);
    if (!stat.isDirectory()) {
      issues.push(`path is not a directory: ${servicePath}`);
    }
  }

  return {
    name,
    status: issues.length === 0 ? "ok" : "fail",
    issues,
    warnings: [],
  };
}

/**
 * Best-effort check for endpoint route definitions in a target repo.
 * Looks for common route patterns that match the endpoint path.
 */
export function checkEndpointInRepo(
  repoPath: string,
  endpoint: string
): boolean {
  // Extract the path portion from the endpoint
  let urlPath: string;
  try {
    const url = new URL(endpoint);
    urlPath = url.pathname;
  } catch {
    // If it's not a valid URL (e.g., env var name), skip the check
    return true;
  }

  // Skip root paths — not meaningful to check
  if (urlPath === "/" || urlPath === "") {
    return true;
  }

  // Escape special regex chars in the path for matching
  const escapedPath = urlPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Look for common route definition patterns matching this path
  const routePatterns = [
    new RegExp(escapedPath),
    // Also try without leading slash
    new RegExp(escapedPath.replace(/^\//, "")),
  ];

  try {
    return searchFilesForPattern(repoPath, routePatterns);
  } catch {
    // If we can't read the repo, treat as passing (best-effort)
    return true;
  }
}

/**
 * Recursively search source files in a directory for any of the given patterns.
 */
function searchFilesForPattern(dir: string, patterns: RegExp[]): boolean {
  const sourceExtensions = new Set([
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
    ".py", ".go", ".java", ".rb", ".rs",
    ".yaml", ".yml", ".json",
  ]);
  const skipDirs = new Set([
    "node_modules", ".git", "dist", "build", "vendor",
    "__pycache__", ".next", ".nuxt", "coverage",
  ]);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      if (searchFilesForPattern(fullPath, patterns)) {
        return true;
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!sourceExtensions.has(ext)) continue;

      try {
        const content = fs.readFileSync(fullPath, "utf-8");
        for (const pattern of patterns) {
          if (pattern.test(content)) {
            return true;
          }
        }
      } catch {
        // Skip files we can't read
      }
    }
  }

  return false;
}

/**
 * Validate a manifest and produce a health report.
 */
export function validateManifest(manifest: Manifest): DoctorReport {
  const checks: ServiceCheck[] = [];

  for (const [name, entry] of Object.entries(manifest.services)) {
    const check = checkServicePath(name, entry.path);

    // In detailed mode, also check endpoints if path is valid
    if (
      manifest.mode === "detailed" &&
      check.status === "ok" &&
      entry.path
    ) {
      const detailedEntry = entry as DetailedServiceEntry;
      for (const endpoint of detailedEntry.endpoints) {
        if (!checkEndpointInRepo(entry.path, endpoint)) {
          check.issues.push(
            `endpoint not found in target repo: ${endpoint}`
          );
          check.status = "fail";
        }
      }
    }

    // Check for CLAUDE.md presence
    if (check.status === "ok" && !entry.hasClaudeMd) {
      check.warnings.push(
        `no CLAUDE.md found at ${entry.path}/CLAUDE.md`
      );
    }

    checks.push(check);
  }

  return {
    checks,
    allPassed: checks.every((c) => c.status === "ok"),
  };
}

/**
 * Print the health report to the console.
 */
export function printReport(report: DoctorReport): void {
  console.log("\nService Health Report:");
  console.log("─".repeat(40));

  for (const check of report.checks) {
    if (check.status === "ok" && check.warnings.length === 0) {
      console.log(`  ${check.name}: OK`);
    } else if (check.status === "ok" && check.warnings.length > 0) {
      for (const warning of check.warnings) {
        console.log(`  ${check.name}: WARN — ${warning}`);
      }
    } else {
      for (const issue of check.issues) {
        console.log(`  ${check.name}: FAIL — ${issue}`);
      }
    }
  }

  console.log("─".repeat(40));

  if (report.allPassed) {
    console.log("All checks passed.");
  } else {
    const failCount = report.checks.filter((c) => c.status === "fail").length;
    console.log(`${failCount} service(s) failed validation.`);
  }
}

export async function doctorCommand(): Promise<void> {
  const rootDir = process.cwd();

  const manifest = readManifest(rootDir);
  if (!manifest) {
    console.error(
      "No .repomesh.json found. Run `npx repo-mesh init` first to set up your project."
    );
    process.exit(1);
  }

  const report = validateManifest(manifest);
  printReport(report);

  if (!report.allPassed) {
    process.exit(1);
  }
}
