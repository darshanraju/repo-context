import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateServices, type AggregatedService } from "./aggregator.js";

describe("aggregateServices", () => {
  it("returns empty array when no services are discovered", () => {
    const result = aggregateServices([], [], [], [], [], [], []);
    assert.deepStrictEqual(result, []);
  });

  it("aggregates services from a single detector", () => {
    const envVarServices = [
      { name: "user", type: "env-var" as const, variable: "USER_SERVICE_URL", source: "/app/.env" },
      { name: "payment", type: "env-var" as const, variable: "PAYMENT_API_BASE", source: "/app/.env" },
    ];

    const result = aggregateServices(envVarServices, [], [], [], [], [], []);

    assert.strictEqual(result.length, 2);
    assert.ok(result.some((s) => s.name === "user"));
    assert.ok(result.some((s) => s.name === "payment"));
  });

  it("deduplicates services with the same normalized name from different detectors", () => {
    const envVarServices = [
      { name: "user", type: "env-var" as const, variable: "USER_SERVICE_URL", source: "/app/.env" },
    ];
    const dockerServices = [
      { name: "user-service", type: "docker-compose" as const, dependsOn: [], source: "/app/docker-compose.yml" },
    ];

    const result = aggregateServices(envVarServices, dockerServices, [], [], [], [], []);

    // 'user' from env-var and 'user-service' from docker-compose should merge
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].name, "user");
    assert.ok(result[0].detectedBy.includes("env-var"));
    assert.ok(result[0].detectedBy.includes("docker-compose"));
  });

  it("tracks all source types a service was discovered from", () => {
    const envVarServices = [
      { name: "payment", type: "env-var" as const, variable: "PAYMENT_SERVICE_URL", source: "/app/.env" },
    ];
    const httpServices = [
      { name: "payment-service.example.com", type: "http" as const, url: "https://payment-service.example.com/api", source: "/app/src/pay.ts" },
    ];
    const k8sServices = [
      { name: "payment-service", type: "kubernetes" as const, source: "/app/k8s/deploy.yaml" },
    ];

    const result = aggregateServices(envVarServices, [], httpServices, [], k8sServices, [], []);

    const paymentService = result.find((s) => s.name === "payment");
    assert.ok(paymentService, "Should have a payment service");
    assert.ok(paymentService.detectedBy.includes("env-var"));
    assert.ok(paymentService.detectedBy.includes("http"));
    assert.ok(paymentService.detectedBy.includes("kubernetes"));
  });

  it("normalizes names by stripping common suffixes like -service, -api, -svc", () => {
    const dockerServices = [
      { name: "auth-service", type: "docker-compose" as const, dependsOn: [], source: "/app/docker-compose.yml" },
    ];
    const grpcServices = [
      { name: "auth", type: "grpc" as const, source: "/app/proto/auth.proto" },
    ];

    const result = aggregateServices([], dockerServices, [], grpcServices, [], [], []);

    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].name, "auth");
    assert.ok(result[0].detectedBy.includes("docker-compose"));
    assert.ok(result[0].detectedBy.includes("grpc"));
  });

  it("keeps distinct services separate", () => {
    const envVarServices = [
      { name: "user", type: "env-var" as const, variable: "USER_SERVICE_URL", source: "/app/.env" },
      { name: "billing", type: "env-var" as const, variable: "BILLING_API_BASE", source: "/app/.env" },
    ];
    const dockerServices = [
      { name: "postgres", type: "docker-compose" as const, dependsOn: [], source: "/app/docker-compose.yml" },
    ];

    const result = aggregateServices(envVarServices, dockerServices, [], [], [], [], []);

    assert.strictEqual(result.length, 3);
    const names = result.map((s) => s.name);
    assert.ok(names.includes("user"));
    assert.ok(names.includes("billing"));
    assert.ok(names.includes("postgres"));
  });

  it("returns results sorted alphabetically by name", () => {
    const envVarServices = [
      { name: "zebra", type: "env-var" as const, variable: "ZEBRA_SERVICE_URL", source: "/app/.env" },
      { name: "alpha", type: "env-var" as const, variable: "ALPHA_SERVICE_URL", source: "/app/.env" },
      { name: "middle", type: "env-var" as const, variable: "MIDDLE_SERVICE_URL", source: "/app/.env" },
    ];

    const result = aggregateServices(envVarServices, [], [], [], [], [], []);

    assert.deepStrictEqual(
      result.map((s) => s.name),
      ["alpha", "middle", "zebra"]
    );
  });

  it("preserves original discovery metadata in sources array", () => {
    const envVarServices = [
      { name: "user", type: "env-var" as const, variable: "USER_SERVICE_URL", source: "/app/.env" },
    ];
    const httpServices = [
      { name: "user-service.example.com", type: "http" as const, url: "https://user-service.example.com/api", source: "/app/src/client.ts" },
    ];

    const result = aggregateServices(envVarServices, [], httpServices, [], [], [], []);

    const userService = result.find((s) => s.name === "user");
    assert.ok(userService, "Should have user service");
    assert.strictEqual(userService.sources.length, 2);
    assert.ok(userService.sources.some((s) => s.type === "env-var"));
    assert.ok(userService.sources.some((s) => s.type === "http"));
  });

  it("deduplicates detectedBy types (same detector finding same service multiple times)", () => {
    const envVarServices = [
      { name: "user", type: "env-var" as const, variable: "USER_SERVICE_URL", source: "/app/.env" },
      { name: "user", type: "env-var" as const, variable: "USER_API_BASE", source: "/app/.env.example" },
    ];

    const result = aggregateServices(envVarServices, [], [], [], [], [], []);

    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].name, "user");
    // detectedBy should not have 'env-var' twice
    const envVarCount = result[0].detectedBy.filter((t) => t === "env-var").length;
    assert.strictEqual(envVarCount, 1, "detectedBy should deduplicate types");
    // But sources should have both original entries
    assert.strictEqual(result[0].sources.length, 2);
  });

  it("normalizes hostnames from HTTP URLs to match service names", () => {
    const httpServices = [
      { name: "orders-api.internal.example.com", type: "http" as const, url: "https://orders-api.internal.example.com/v1/orders", source: "/app/src/api.ts" },
    ];
    const dockerServices = [
      { name: "orders-api", type: "docker-compose" as const, dependsOn: [], source: "/app/docker-compose.yml" },
    ];

    const result = aggregateServices([], dockerServices, httpServices, [], [], [], []);

    // Should merge because 'orders-api.internal.example.com' -> 'orders-api' -> 'orders' and 'orders-api' -> 'orders'
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].name, "orders");
  });

  it("handles message queue services with role information", () => {
    const mqServices = [
      { name: "user-events", type: "message-queue" as const, role: "publisher" as const, source: "/app/src/publisher.ts" },
      { name: "user-events", type: "message-queue" as const, role: "consumer" as const, source: "/app/src/consumer.ts" },
    ];

    const result = aggregateServices([], [], [], [], [], [], mqServices);

    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].name, "user-events");
    assert.strictEqual(result[0].sources.length, 2);
  });

  it("handles graphql and openapi services", () => {
    const graphqlOpenapiServices = [
      { name: "api.example.com", type: "graphql" as const, url: "https://api.example.com/graphql", source: "/app/src/gql.ts" },
      { name: "pet-store", type: "openapi" as const, source: "/app/openapi.yml" },
    ];

    const result = aggregateServices([], [], [], [], [], graphqlOpenapiServices, []);

    assert.strictEqual(result.length, 2);
    assert.ok(result.some((s) => s.detectedBy.includes("graphql")));
    assert.ok(result.some((s) => s.detectedBy.includes("openapi")));
  });

  it("merges services across many detectors", () => {
    const envVarServices = [
      { name: "auth", type: "env-var" as const, variable: "AUTH_SERVICE_URL", source: "/app/.env" },
    ];
    const dockerServices = [
      { name: "auth-service", type: "docker-compose" as const, dependsOn: [], source: "/app/docker-compose.yml" },
    ];
    const grpcServices = [
      { name: "auth", type: "grpc" as const, source: "/app/proto/auth.proto" },
    ];
    const k8sServices = [
      { name: "auth-service", type: "kubernetes" as const, source: "/app/k8s/auth.yaml" },
    ];

    const result = aggregateServices(envVarServices, dockerServices, [], grpcServices, k8sServices, [], []);

    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].name, "auth");
    assert.strictEqual(result[0].detectedBy.length, 4);
    assert.strictEqual(result[0].sources.length, 4);
  });
});
