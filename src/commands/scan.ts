import * as fs from "node:fs";
import * as path from "node:path";
import { confirm } from "@inquirer/prompts";
import { discoverServices } from "./init.js";
import type { ServiceMapping, AnalysisMode } from "./init.js";
import { buildManifest, writeManifest } from "../manifest.js";
import type { Manifest, DetailedServiceEntry } from "../manifest.js";
import { writeClaudeMd } from "../claude-md.js";
import { writeCursorrules } from "../cursorrules.js";
import { writeSkill } from "../skill.js";

export interface ScanDiff {
  added: string[];
  removed: string[];
  changedEndpoints: Map<string, { added: string[]; removed: string[] }>;
  claudeMdChanged: Map<string, { from: boolean; to: boolean }>;
}

/**
 * Read the existing .repomesh.json manifest from the project root.
 * Returns null if it doesn't exist.
 */
export function readManifest(rootDir: string): Manifest | null {
  const filePath = path.join(rootDir, ".repomesh.json");
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const content = fs.readFileSync(filePath, "utf-8");
  return JSON.parse(content) as Manifest;
}

/**
 * Compute the diff between old and new service sets.
 */
export function computeDiff(
  oldManifest: Manifest,
  newManifest: Manifest
): ScanDiff {
  const oldNames = new Set(Object.keys(oldManifest.services));
  const newNames = new Set(Object.keys(newManifest.services));

  const added: string[] = [];
  const removed: string[] = [];
  const changedEndpoints = new Map<string, { added: string[]; removed: string[] }>();

  for (const name of newNames) {
    if (!oldNames.has(name)) {
      added.push(name);
    }
  }

  for (const name of oldNames) {
    if (!newNames.has(name)) {
      removed.push(name);
    }
  }

  // Check endpoint changes in detailed mode
  if (oldManifest.mode === "detailed" && newManifest.mode === "detailed") {
    for (const name of newNames) {
      if (!oldNames.has(name)) continue;

      const oldEntry = oldManifest.services[name] as DetailedServiceEntry;
      const newEntry = newManifest.services[name] as DetailedServiceEntry;

      const oldEndpoints = new Set(oldEntry.endpoints);
      const newEndpoints = new Set(newEntry.endpoints);

      const addedEndpoints = [...newEndpoints].filter((e) => !oldEndpoints.has(e));
      const removedEndpoints = [...oldEndpoints].filter((e) => !newEndpoints.has(e));

      if (addedEndpoints.length > 0 || removedEndpoints.length > 0) {
        changedEndpoints.set(name, {
          added: addedEndpoints,
          removed: removedEndpoints,
        });
      }
    }
  }

  // Check CLAUDE.md status changes
  const claudeMdChanged = new Map<string, { from: boolean; to: boolean }>();
  for (const name of newNames) {
    if (!oldNames.has(name)) continue;
    const oldEntry = oldManifest.services[name];
    const newEntry = newManifest.services[name];
    const oldHas = "hasClaudeMd" in oldEntry ? oldEntry.hasClaudeMd : false;
    const newHas = "hasClaudeMd" in newEntry ? newEntry.hasClaudeMd : false;
    if (oldHas !== newHas) {
      claudeMdChanged.set(name, { from: oldHas, to: newHas });
    }
  }

  return { added, removed, changedEndpoints, claudeMdChanged };
}

/**
 * Check if there are any changes in the diff.
 */
export function hasChanges(diff: ScanDiff): boolean {
  return diff.added.length > 0 || diff.removed.length > 0 || diff.changedEndpoints.size > 0 || diff.claudeMdChanged.size > 0;
}

/**
 * Print a diff-style report of changes.
 */
export function printDiffReport(diff: ScanDiff): void {
  if (diff.added.length > 0) {
    console.log("\nAdded services:");
    for (const name of diff.added) {
      console.log(`  + ${name}`);
    }
  }

  if (diff.removed.length > 0) {
    console.log("\nRemoved services:");
    for (const name of diff.removed) {
      console.log(`  - ${name}`);
    }
  }

  if (diff.changedEndpoints.size > 0) {
    console.log("\nChanged endpoints:");
    for (const [name, changes] of diff.changedEndpoints) {
      console.log(`  ${name}:`);
      for (const endpoint of changes.added) {
        console.log(`    + ${endpoint}`);
      }
      for (const endpoint of changes.removed) {
        console.log(`    - ${endpoint}`);
      }
    }
  }

  if (diff.claudeMdChanged.size > 0) {
    console.log("\nCLAUDE.md changes:");
    for (const [name, change] of diff.claudeMdChanged) {
      if (change.to) {
        console.log(`  ~ ${name}: CLAUDE.md added`);
      } else {
        console.log(`  ~ ${name}: CLAUDE.md removed`);
      }
    }
  }
}

export async function scanCommand(): Promise<void> {
  const rootDir = process.cwd();

  // Check for existing manifest
  const oldManifest = readManifest(rootDir);
  if (!oldManifest) {
    console.error(
      "No .repomesh.json found. Run `npx repo-mesh init` first to set up your project."
    );
    process.exit(1);
  }

  const mode: AnalysisMode = oldManifest.mode;

  console.log(`Re-scanning for service dependencies (${mode} mode)...`);
  const services = await discoverServices(rootDir);

  // Reuse existing path mappings for services that still exist
  const oldServiceNames = Object.keys(oldManifest.services);
  const mappings: ServiceMapping[] = [];

  for (const name of oldServiceNames) {
    const entry = oldManifest.services[name];
    // Keep existing mappings for services that are still discovered
    if (services.some((s) => s.name === name)) {
      mappings.push({ name, path: entry.path });
    }
  }

  // Add newly discovered services (they'll need paths from old manifest or be added with discovery)
  for (const service of services) {
    if (!mappings.some((m) => m.name === service.name)) {
      // New service — we can't map it without user input, so skip for now
      // It will show up as "added" in the diff
    }
  }

  // Build new manifest with same mode
  const newManifest = buildManifest(mode, mappings, services);

  // Also include newly discovered services in the new manifest for diffing
  // But they won't have paths since they're new
  const newManifestForDiff = buildManifestForDiff(mode, services, oldManifest);

  const diff = computeDiff(oldManifest, newManifestForDiff);

  if (!hasChanges(diff)) {
    console.log("No changes detected.");
    return;
  }

  printDiffReport(diff);

  const shouldUpdate = await confirm({
    message: "\nUpdate .repomesh.json, CLAUDE.md, and .cursorrules?",
  });

  if (!shouldUpdate) {
    console.log("No changes made.");
    return;
  }

  // Update all files — only include services that have paths (existing mappings)
  const manifestPath = writeManifest(rootDir, newManifest);
  console.log(`\nManifest updated at ${manifestPath}`);

  const claudeMdPath = writeClaudeMd(rootDir, newManifest);
  console.log(`CLAUDE.md updated at ${claudeMdPath}`);

  const cursorrulesPath = writeCursorrules(rootDir, newManifest);
  console.log(`.cursorrules updated at ${cursorrulesPath}`);

  const skillPath = writeSkill(rootDir);
  console.log(`Skill updated at ${skillPath}`);
}

/**
 * Build a manifest-like structure for diffing that includes all discovered services,
 * using existing paths for known services and empty path for new ones.
 */
function buildManifestForDiff(
  mode: AnalysisMode,
  services: import("../aggregator.js").AggregatedService[],
  oldManifest: Manifest
): Manifest {
  // Create mappings for all discovered services
  const allMappings: ServiceMapping[] = services.map((s) => {
    const oldEntry = oldManifest.services[s.name];
    return {
      name: s.name,
      path: oldEntry ? oldEntry.path : "",
    };
  });

  return buildManifest(mode, allMappings, services);
}
