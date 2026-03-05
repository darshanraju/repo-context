import * as fs from "node:fs";
import * as path from "node:path";
import { select, input } from "@inquirer/prompts";
import { scanFiles } from "../scanner.js";
import { aggregateServices } from "../aggregator.js";
import type { AggregatedService } from "../aggregator.js";
import { detectEnvVarServices } from "../detectors/env-var.js";
import { detectDockerComposeServices } from "../detectors/docker-compose.js";
import { detectHttpServices } from "../detectors/http.js";
import { detectGrpcServices } from "../detectors/grpc.js";
import { detectKubernetesServices } from "../detectors/kubernetes.js";
import { detectGraphqlOpenapiServices } from "../detectors/graphql-openapi.js";
import { detectMessageQueueServices } from "../detectors/message-queue.js";
import { buildManifest, writeManifest } from "../manifest.js";
import { writeClaudeMd } from "../claude-md.js";
import { writeCursorrules } from "../cursorrules.js";
import { writeSkill } from "../skill.js";

export type AnalysisMode = "basic" | "detailed";

export interface ServiceMapping {
  name: string;
  path: string;
}

export interface InitResult {
  mode: AnalysisMode;
  mappings: ServiceMapping[];
  services: AggregatedService[];
}

/**
 * Run all detectors against the project and return aggregated services.
 */
export async function discoverServices(rootDir: string): Promise<AggregatedService[]> {
  const scannedFiles = await scanFiles(rootDir);

  const envVarServices = detectEnvVarServices(rootDir, scannedFiles);
  const dockerComposeServices = detectDockerComposeServices(rootDir);
  const httpServices = detectHttpServices(scannedFiles);
  const grpcServices = detectGrpcServices(scannedFiles);
  const kubernetesServices = detectKubernetesServices(scannedFiles);
  const graphqlOpenapiServices = detectGraphqlOpenapiServices(scannedFiles);
  const messageQueueServices = detectMessageQueueServices(scannedFiles);

  return aggregateServices(
    envVarServices,
    dockerComposeServices,
    httpServices,
    grpcServices,
    kubernetesServices,
    graphqlOpenapiServices,
    messageQueueServices
  );
}

/**
 * Prompt the user to select an analysis mode.
 */
export async function promptAnalysisMode(): Promise<AnalysisMode> {
  return select<AnalysisMode>({
    message: "Select analysis mode:",
    choices: [
      {
        name: "Basic (service names and paths)",
        value: "basic",
      },
      {
        name: "Detailed (also tracks endpoints)",
        value: "detailed",
      },
    ],
  });
}

/**
 * Prompt the user to map each discovered service to a local directory.
 * Returns only the services that were mapped (not skipped).
 */
export async function promptServiceMappings(
  services: AggregatedService[]
): Promise<ServiceMapping[]> {
  const mappings: ServiceMapping[] = [];

  for (const service of services) {
    let resolved: string | null = null;

    while (resolved === null) {
      const answer = await input({
        message: `Where is ${service.name} located locally? (path or skip)`,
      });

      const trimmed = answer.trim();

      if (trimmed.toLowerCase() === "skip" || trimmed === "") {
        break;
      }

      const fullPath = path.isAbsolute(trimmed)
        ? trimmed
        : path.resolve(process.cwd(), trimmed);

      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          resolved = fullPath;
        } else {
          console.log(`"${fullPath}" is not a directory. Please try again.`);
        }
      } catch {
        console.log(`"${fullPath}" does not exist. Please try again.`);
      }
    }

    if (resolved !== null) {
      mappings.push({ name: service.name, path: resolved });
    }
  }

  return mappings;
}

export async function initCommand(): Promise<void> {
  const rootDir = process.cwd();

  console.log("Scanning for service dependencies...");
  const services = await discoverServices(rootDir);

  if (services.length === 0) {
    console.log("No service dependencies detected.");
    return;
  }

  console.log(`\nFound ${services.length} service(s):`);
  for (const service of services) {
    console.log(`  - ${service.name} (detected by: ${service.detectedBy.join(", ")})`);
  }
  console.log();

  const mode = await promptAnalysisMode();
  const mappings = await promptServiceMappings(services);

  if (mappings.length === 0) {
    console.log("\nNo services were mapped. Nothing to generate.");
    return;
  }

  const manifest = buildManifest(mode, mappings, services);

  console.log(`\nMapped ${mappings.length} service(s) in ${mode} mode.`);
  for (const [name, entry] of Object.entries(manifest.services)) {
    const claudeStatus = entry.hasClaudeMd ? "(has CLAUDE.md)" : "(no CLAUDE.md)";
    console.log(`  - ${name} -> ${entry.path} ${claudeStatus}`);
  }
  const manifestPath = writeManifest(rootDir, manifest);
  console.log(`\nManifest written to ${manifestPath}`);

  const claudeMdPath = writeClaudeMd(rootDir, manifest);
  console.log(`CLAUDE.md updated at ${claudeMdPath}`);

  const cursorrulesPath = writeCursorrules(rootDir, manifest);
  console.log(`.cursorrules updated at ${cursorrulesPath}`);

  const skillPath = writeSkill(rootDir);
  console.log(`Skill installed at ${skillPath}`);
}
