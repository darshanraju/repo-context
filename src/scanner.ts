import path from "node:path";
import { globby } from "globby";

const IGNORED_DIRS = [
  "node_modules",
  ".git",
  "dist",
  "build",
  "vendor",
  ".next",
  ".nuxt",
  ".output",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  ".tox",
  "target",
  "bin",
  "obj",
];

/**
 * Recursively scan a directory for source files, respecting .gitignore
 * and skipping common non-source directories.
 */
export async function scanFiles(rootDir: string): Promise<string[]> {
  const absoluteRoot = path.resolve(rootDir);

  const ignorePatterns = IGNORED_DIRS.map((dir) => `**/${dir}/**`);

  const files = await globby("**/*", {
    cwd: absoluteRoot,
    absolute: true,
    dot: false,
    onlyFiles: true,
    ignore: ignorePatterns,
    followSymbolicLinks: false,
    gitignore: true,
  });

  return files.sort();
}
