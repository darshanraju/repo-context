import * as fs from "node:fs";
import * as path from "node:path";
import type { AnalysisMode, ServiceMapping } from "./commands/init.js";
import type { AggregatedService } from "./aggregator.js";

export interface BasicServiceEntry {
  path: string;
  hasClaudeMd: boolean;
}

export interface DetailedServiceEntry {
  path: string;
  hasClaudeMd: boolean;
  endpoints: string[];
  sources: string[];
}

export interface BasicManifest {
  mode: "basic";
  services: Record<string, BasicServiceEntry>;
}

export interface DetailedManifest {
  mode: "detailed";
  services: Record<string, DetailedServiceEntry>;
}

export type Manifest = BasicManifest | DetailedManifest;

/**
 * Extract endpoint strings from an aggregated service's sources.
 * Pulls URLs from HTTP and GraphQL detections, variable names from env-var, etc.
 */
function extractEndpoints(service: AggregatedService): string[] {
  const endpoints: string[] = [];

  for (const source of service.sources) {
    if (source.type === "http" && "url" in source) {
      endpoints.push(source.url);
    } else if (source.type === "graphql" && "url" in source) {
      endpoints.push(source.url);
    } else if (source.type === "env-var" && "variable" in source) {
      endpoints.push(source.variable);
    }
  }

  // Deduplicate
  return [...new Set(endpoints)];
}

/**
 * Extract unique source file paths from an aggregated service's sources.
 */
function extractSourceFiles(service: AggregatedService): string[] {
  const files: string[] = [];

  for (const source of service.sources) {
    if ("source" in source) {
      files.push(source.source);
    }
  }

  // Deduplicate
  return [...new Set(files)];
}

/**
 * Build the manifest object from init results.
 */
export function buildManifest(
  mode: AnalysisMode,
  mappings: ServiceMapping[],
  services: AggregatedService[]
): Manifest {
  if (mode === "basic") {
    const serviceEntries: Record<string, BasicServiceEntry> = {};
    for (const mapping of mappings) {
      const hasClaudeMd = fs.existsSync(path.join(mapping.path, "CLAUDE.md"));
      serviceEntries[mapping.name] = { path: mapping.path, hasClaudeMd };
    }
    return { mode: "basic", services: serviceEntries };
  }

  // detailed mode
  const serviceEntries: Record<string, DetailedServiceEntry> = {};
  for (const mapping of mappings) {
    const aggregated = services.find((s) => s.name === mapping.name);
    const endpoints = aggregated ? extractEndpoints(aggregated) : [];
    const sources = aggregated ? extractSourceFiles(aggregated) : [];

    serviceEntries[mapping.name] = {
      path: mapping.path,
      hasClaudeMd: fs.existsSync(path.join(mapping.path, "CLAUDE.md")),
      endpoints,
      sources,
    };
  }
  return { mode: "detailed", services: serviceEntries };
}

/**
 * Write the .repomesh.json manifest file to the given root directory.
 */
export function writeManifest(rootDir: string, manifest: Manifest): string {
  const filePath = path.join(rootDir, ".repomesh.json");
  const content = JSON.stringify(manifest, null, 2) + "\n";
  fs.writeFileSync(filePath, content, "utf-8");
  return filePath;
}
