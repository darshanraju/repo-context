import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { buildManifest, writeManifest } from "./manifest.js";
import type { AggregatedService } from "./aggregator.js";
import type { ServiceMapping } from "./commands/init.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "manifest-test-"));
}

describe("buildManifest", () => {
  it("builds a basic mode manifest with service paths", () => {
    const mappings: ServiceMapping[] = [
      { name: "auth", path: "/repos/auth-service" },
      { name: "payments", path: "/repos/payments" },
    ];
    const services: AggregatedService[] = [];

    const manifest = buildManifest("basic", mappings, services);

    assert.equal(manifest.mode, "basic");
    assert.deepEqual(manifest.services, {
      auth: { path: "/repos/auth-service", hasClaudeMd: false },
      payments: { path: "/repos/payments", hasClaudeMd: false },
    });
  });

  it("builds a basic mode manifest with no extra fields", () => {
    const mappings: ServiceMapping[] = [
      { name: "user", path: "/repos/user" },
    ];
    const services: AggregatedService[] = [
      {
        name: "user",
        detectedBy: ["http"],
        sources: [
          { name: "user", type: "http" as const, url: "https://user-api.example.com/users", source: "/app/client.ts" },
        ],
      },
    ];

    const manifest = buildManifest("basic", mappings, services);

    assert.equal(manifest.mode, "basic");
    // Basic mode should not include endpoints or sources
    const entry = manifest.services["user"];
    assert.equal(entry.path, "/repos/user");
    assert.equal("endpoints" in entry, false);
    assert.equal("sources" in entry, false);
  });

  it("builds a detailed mode manifest with endpoints and sources", () => {
    const mappings: ServiceMapping[] = [
      { name: "user", path: "/repos/user-service" },
    ];
    const services: AggregatedService[] = [
      {
        name: "user",
        detectedBy: ["http", "env-var"],
        sources: [
          { name: "user", type: "http" as const, url: "https://user-api.example.com/users", source: "/app/client.ts" },
          { name: "user", type: "env-var" as const, variable: "USER_SERVICE_URL", source: "/app/.env" },
        ],
      },
    ];

    const manifest = buildManifest("detailed", mappings, services);

    assert.equal(manifest.mode, "detailed");
    const entry = manifest.services["user"] as { path: string; endpoints: string[]; sources: string[] };
    assert.equal(entry.path, "/repos/user-service");
    assert.deepEqual(entry.endpoints, ["https://user-api.example.com/users", "USER_SERVICE_URL"]);
    assert.deepEqual(entry.sources, ["/app/client.ts", "/app/.env"]);
  });

  it("deduplicates endpoints and sources in detailed mode", () => {
    const mappings: ServiceMapping[] = [
      { name: "orders", path: "/repos/orders" },
    ];
    const services: AggregatedService[] = [
      {
        name: "orders",
        detectedBy: ["http"],
        sources: [
          { name: "orders", type: "http" as const, url: "https://orders.example.com/api", source: "/app/orders.ts" },
          { name: "orders", type: "http" as const, url: "https://orders.example.com/api", source: "/app/orders.ts" },
        ],
      },
    ];

    const manifest = buildManifest("detailed", mappings, services);

    const entry = manifest.services["orders"] as { path: string; endpoints: string[]; sources: string[] };
    assert.equal(entry.endpoints.length, 1);
    assert.equal(entry.sources.length, 1);
  });

  it("handles detailed mode when service has no matching aggregated entry", () => {
    const mappings: ServiceMapping[] = [
      { name: "unknown", path: "/repos/unknown" },
    ];
    const services: AggregatedService[] = [];

    const manifest = buildManifest("detailed", mappings, services);

    const entry = manifest.services["unknown"] as { path: string; endpoints: string[]; sources: string[] };
    assert.equal(entry.path, "/repos/unknown");
    assert.deepEqual(entry.endpoints, []);
    assert.deepEqual(entry.sources, []);
  });

  it("extracts graphql endpoints in detailed mode", () => {
    const mappings: ServiceMapping[] = [
      { name: "gateway", path: "/repos/gateway" },
    ];
    const services: AggregatedService[] = [
      {
        name: "gateway",
        detectedBy: ["graphql"],
        sources: [
          { name: "gateway", type: "graphql" as const, url: "https://gateway.example.com/graphql", source: "/app/gql.ts" },
        ],
      },
    ];

    const manifest = buildManifest("detailed", mappings, services);

    const entry = manifest.services["gateway"] as { path: string; endpoints: string[]; sources: string[] };
    assert.deepEqual(entry.endpoints, ["https://gateway.example.com/graphql"]);
    assert.deepEqual(entry.sources, ["/app/gql.ts"]);
  });

  it("returns empty services object when no mappings provided", () => {
    const manifest = buildManifest("basic", [], []);
    assert.deepEqual(manifest.services, {});
  });

  it("sets hasClaudeMd to true when target repo has CLAUDE.md", () => {
    const targetDir = createTempDir();
    fs.writeFileSync(path.join(targetDir, "CLAUDE.md"), "# Context", "utf-8");

    const mappings: ServiceMapping[] = [
      { name: "auth", path: targetDir },
    ];
    const services: AggregatedService[] = [];

    const manifest = buildManifest("basic", mappings, services);

    assert.equal(manifest.services.auth.hasClaudeMd, true);
    fs.rmSync(targetDir, { recursive: true, force: true });
  });

  it("sets hasClaudeMd to false when target repo lacks CLAUDE.md", () => {
    const targetDir = createTempDir();

    const mappings: ServiceMapping[] = [
      { name: "auth", path: targetDir },
    ];
    const services: AggregatedService[] = [];

    const manifest = buildManifest("basic", mappings, services);

    assert.equal(manifest.services.auth.hasClaudeMd, false);
    fs.rmSync(targetDir, { recursive: true, force: true });
  });

  it("sets hasClaudeMd in detailed mode", () => {
    const targetDir = createTempDir();
    fs.writeFileSync(path.join(targetDir, "CLAUDE.md"), "# Context", "utf-8");

    const mappings: ServiceMapping[] = [
      { name: "user", path: targetDir },
    ];
    const services: AggregatedService[] = [
      {
        name: "user",
        detectedBy: ["http"],
        sources: [
          { name: "user", type: "http" as const, url: "https://user.example.com/api", source: "/app/client.ts" },
        ],
      },
    ];

    const manifest = buildManifest("detailed", mappings, services);

    const entry = manifest.services["user"] as { path: string; hasClaudeMd: boolean; endpoints: string[]; sources: string[] };
    assert.equal(entry.hasClaudeMd, true);
    fs.rmSync(targetDir, { recursive: true, force: true });
  });
});

describe("writeManifest", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("writes .repomesh.json to the root directory", () => {
    const manifest = buildManifest("basic", [
      { name: "auth", path: "/repos/auth" },
    ], []);

    const filePath = writeManifest(tempDir, manifest);

    assert.equal(filePath, path.join(tempDir, ".repomesh.json"));
    assert.ok(fs.existsSync(filePath));
  });

  it("writes valid JSON content", () => {
    const manifest = buildManifest("basic", [
      { name: "auth", path: "/repos/auth" },
    ], []);

    const filePath = writeManifest(tempDir, manifest);
    const content = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(content);

    assert.deepEqual(parsed, manifest);
  });

  it("uses 2-space indentation", () => {
    const manifest = buildManifest("basic", [
      { name: "auth", path: "/repos/auth" },
    ], []);

    writeManifest(tempDir, manifest);
    const content = fs.readFileSync(path.join(tempDir, ".repomesh.json"), "utf-8");

    // Check that 2-space indentation is used (not tabs or 4 spaces)
    assert.ok(content.includes('  "mode"'));
    assert.ok(content.includes('  "services"'));
  });

  it("stores absolute paths", () => {
    const manifest = buildManifest("basic", [
      { name: "auth", path: "/absolute/path/to/auth" },
    ], []);

    writeManifest(tempDir, manifest);
    const content = fs.readFileSync(path.join(tempDir, ".repomesh.json"), "utf-8");
    const parsed = JSON.parse(content);

    assert.equal(parsed.services.auth.path, "/absolute/path/to/auth");
  });

  it("writes detailed mode manifest with all fields", () => {
    const services: AggregatedService[] = [
      {
        name: "user",
        detectedBy: ["http"],
        sources: [
          { name: "user", type: "http" as const, url: "https://user.example.com/api", source: "/app/src/client.ts" },
        ],
      },
    ];

    const manifest = buildManifest("detailed", [
      { name: "user", path: "/repos/user" },
    ], services);

    writeManifest(tempDir, manifest);
    const content = fs.readFileSync(path.join(tempDir, ".repomesh.json"), "utf-8");
    const parsed = JSON.parse(content);

    assert.equal(parsed.mode, "detailed");
    assert.equal(parsed.services.user.path, "/repos/user");
    assert.deepEqual(parsed.services.user.endpoints, ["https://user.example.com/api"]);
    assert.deepEqual(parsed.services.user.sources, ["/app/src/client.ts"]);
  });

  it("overwrites existing .repomesh.json file", () => {
    const oldManifest = buildManifest("basic", [
      { name: "old", path: "/repos/old" },
    ], []);
    writeManifest(tempDir, oldManifest);

    const newManifest = buildManifest("basic", [
      { name: "new", path: "/repos/new" },
    ], []);
    writeManifest(tempDir, newManifest);

    const content = fs.readFileSync(path.join(tempDir, ".repomesh.json"), "utf-8");
    const parsed = JSON.parse(content);

    assert.equal(parsed.services.new.path, "/repos/new");
    assert.equal("old" in parsed.services, false);
  });
});
