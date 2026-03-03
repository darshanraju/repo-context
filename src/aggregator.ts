import type { EnvVarService } from "./detectors/env-var.js";
import type { DockerComposeService } from "./detectors/docker-compose.js";
import type { HttpService } from "./detectors/http.js";
import type { GrpcService } from "./detectors/grpc.js";
import type { KubernetesService } from "./detectors/kubernetes.js";
import type { GraphqlOpenapiService } from "./detectors/graphql-openapi.js";
import type { MessageQueueService } from "./detectors/message-queue.js";

type DiscoveredService =
  | EnvVarService
  | DockerComposeService
  | HttpService
  | GrpcService
  | KubernetesService
  | GraphqlOpenapiService
  | MessageQueueService;

export interface AggregatedService {
  name: string;
  detectedBy: string[];
  sources: DiscoveredService[];
}

const SERVICE_SUFFIXES = ["-service", "-svc", "-api", "-server", "-backend"];

/**
 * Normalize a service name for deduplication:
 * - lowercase
 * - strip common suffixes (-service, -svc, -api, etc.)
 * - strip domain parts from hostnames (e.g., "orders-api.internal.example.com" -> "orders-api")
 */
function normalizeName(name: string): string {
  let normalized = name.toLowerCase();

  // If it looks like a hostname (contains dots), extract the first segment
  if (normalized.includes(".")) {
    normalized = normalized.split(".")[0];
  }

  // Strip common service suffixes
  for (const suffix of SERVICE_SUFFIXES) {
    if (normalized.endsWith(suffix) && normalized.length > suffix.length) {
      normalized = normalized.slice(0, -suffix.length);
      break;
    }
  }

  return normalized;
}

/**
 * Aggregate results from all detectors, deduplicate by normalized name,
 * and return a sorted array of unique services with discovery metadata.
 */
export function aggregateServices(
  envVarServices: EnvVarService[],
  dockerComposeServices: DockerComposeService[],
  httpServices: HttpService[],
  grpcServices: GrpcService[],
  kubernetesServices: KubernetesService[],
  graphqlOpenapiServices: GraphqlOpenapiService[],
  messageQueueServices: MessageQueueService[]
): AggregatedService[] {
  const allServices: DiscoveredService[] = [
    ...envVarServices,
    ...dockerComposeServices,
    ...httpServices,
    ...grpcServices,
    ...kubernetesServices,
    ...graphqlOpenapiServices,
    ...messageQueueServices,
  ];

  // Group by normalized name
  const groups = new Map<string, { sources: DiscoveredService[]; types: Set<string> }>();

  for (const service of allServices) {
    const key = normalizeName(service.name);
    let group = groups.get(key);
    if (!group) {
      group = { sources: [], types: new Set() };
      groups.set(key, group);
    }
    group.sources.push(service);
    group.types.add(service.type);
  }

  // Build aggregated results
  const results: AggregatedService[] = [];
  for (const [name, group] of groups) {
    results.push({
      name,
      detectedBy: [...group.types].sort(),
      sources: group.sources,
    });
  }

  // Sort alphabetically by name
  results.sort((a, b) => a.name.localeCompare(b.name));

  return results;
}
