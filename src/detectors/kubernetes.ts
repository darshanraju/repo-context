import fs from "node:fs";
import { parseAllDocuments } from "yaml";

export interface KubernetesService {
  name: string;
  type: "kubernetes";
  source: string;
}

const K8S_KINDS = new Set([
  "Service",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
]);

/**
 * Pattern to extract service references from Kubernetes env var values.
 * Matches:
 *   - http://service-name:port
 *   - service-name.namespace.svc.cluster.local
 */
const SVC_CLUSTER_LOCAL_PATTERN =
  /([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9-]+)?\.svc\.cluster\.local/g;
const HTTP_SERVICE_REF_PATTERN =
  /https?:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?::\d+)/g;

/**
 * Detect service dependencies from Kubernetes manifests.
 *
 * @param scannedFiles - Array of absolute file paths from the file scanner
 * @returns Array of discovered services with type 'kubernetes'
 */
export function detectKubernetesServices(
  scannedFiles: string[]
): KubernetesService[] {
  const results: KubernetesService[] = [];
  const seen = new Set<string>();

  function addService(name: string, source: string): void {
    const key = `${name}:${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ name, type: "kubernetes", source });
  }

  for (const filePath of scannedFiles) {
    if (!filePath.endsWith(".yaml") && !filePath.endsWith(".yml")) continue;

    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }

    let docs;
    try {
      docs = parseAllDocuments(content);
    } catch {
      continue;
    }

    for (const doc of docs) {
      const parsed = doc.toJSON();
      if (!parsed || typeof parsed !== "object") continue;

      const kind = parsed.kind as string | undefined;
      if (!kind || !K8S_KINDS.has(kind)) continue;

      // Extract metadata.name
      const metadataName = parsed.metadata?.name as string | undefined;
      if (metadataName) {
        addService(metadataName, filePath);
      }

      // Extract service references from env var definitions in pod specs
      extractEnvServiceRefs(parsed, filePath, addService);
    }
  }

  return results;
}

/**
 * Recursively search for container env definitions in a K8s manifest
 * and extract service references from their values.
 */
function extractEnvServiceRefs(
  obj: Record<string, unknown>,
  filePath: string,
  addService: (name: string, source: string) => void
): void {
  // Look for containers arrays (spec.template.spec.containers, spec.containers, etc.)
  const containers = findContainers(obj);

  for (const container of containers) {
    const env = container.env as
      | Array<{ name?: string; value?: string }>
      | undefined;
    if (!Array.isArray(env)) continue;

    for (const envVar of env) {
      if (!envVar.value || typeof envVar.value !== "string") continue;

      // Match http://service-name:port patterns
      HTTP_SERVICE_REF_PATTERN.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = HTTP_SERVICE_REF_PATTERN.exec(envVar.value)) !== null) {
        addService(match[1], filePath);
      }

      // Match service-name.namespace.svc.cluster.local patterns
      SVC_CLUSTER_LOCAL_PATTERN.lastIndex = 0;
      while ((match = SVC_CLUSTER_LOCAL_PATTERN.exec(envVar.value)) !== null) {
        addService(match[1], filePath);
      }
    }
  }
}

/**
 * Find container arrays within a Kubernetes manifest.
 * Handles nested spec.template.spec.containers and spec.containers.
 */
function findContainers(
  obj: Record<string, unknown>
): Array<Record<string, unknown>> {
  const containers: Array<Record<string, unknown>> = [];

  function walk(current: unknown): void {
    if (!current || typeof current !== "object" || Array.isArray(current))
      return;

    const record = current as Record<string, unknown>;

    if (Array.isArray(record.containers)) {
      for (const c of record.containers) {
        if (c && typeof c === "object") {
          containers.push(c as Record<string, unknown>);
        }
      }
    }

    for (const value of Object.values(record)) {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        walk(value);
      }
    }
  }

  walk(obj);
  return containers;
}
