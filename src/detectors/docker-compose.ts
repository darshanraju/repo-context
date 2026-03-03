import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

export interface DockerComposeService {
  name: string;
  type: "docker-compose";
  dependsOn: string[];
  source: string;
}

interface ComposeFile {
  services?: Record<
    string,
    {
      depends_on?: string[] | Record<string, unknown>;
      [key: string]: unknown;
    }
  >;
  [key: string]: unknown;
}

const COMPOSE_FILENAMES = [
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
];

/**
 * Extract depends_on as an array of service names.
 * depends_on can be either an array of strings or an object with service names as keys.
 */
function parseDependsOn(
  dependsOn: string[] | Record<string, unknown> | undefined
): string[] {
  if (!dependsOn) return [];
  if (Array.isArray(dependsOn)) return dependsOn;
  if (typeof dependsOn === "object") return Object.keys(dependsOn);
  return [];
}

/**
 * Detect service dependencies defined in docker-compose files.
 *
 * @param rootDir - The root directory of the project
 * @returns Array of discovered services with type 'docker-compose'
 */
export function detectDockerComposeServices(
  rootDir: string
): DockerComposeService[] {
  const results: DockerComposeService[] = [];

  for (const fileName of COMPOSE_FILENAMES) {
    const filePath = path.join(rootDir, fileName);
    if (!fs.existsSync(filePath)) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    let parsed: ComposeFile;
    try {
      parsed = parseYaml(content) as ComposeFile;
    } catch {
      continue;
    }

    if (!parsed?.services || typeof parsed.services !== "object") continue;

    for (const [serviceName, serviceConfig] of Object.entries(
      parsed.services
    )) {
      const dependsOn = parseDependsOn(serviceConfig?.depends_on);
      results.push({
        name: serviceName,
        type: "docker-compose",
        dependsOn,
        source: filePath,
      });
    }
  }

  return results;
}
