import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { detectGraphqlOpenapiServices } from "./graphql-openapi.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "graphql-openapi-detector-"));
}

function writeFile(dir: string, name: string, content: string): string {
  const filePath = path.join(dir, name);
  const fileDir = path.dirname(filePath);
  if (!fs.existsSync(fileDir)) {
    fs.mkdirSync(fileDir, { recursive: true });
  }
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe("detectGraphqlOpenapiServices", () => {
  // --- GraphQL tests ---

  it("detects Apollo Client with URI", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "apollo.ts",
      `
import { ApolloClient, InMemoryCache } from '@apollo/client';

const client = new ApolloClient({
  uri: 'https://api.example.com/graphql',
  cache: new InMemoryCache(),
});
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(results.length > 0, "Should detect Apollo Client");
    assert.ok(
      results.some((r) => r.type === "graphql" && r.name === "api.example.com"),
      "Should extract hostname from Apollo URI"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects createHttpLink URI", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "link.ts",
      `
import { createHttpLink } from '@apollo/client';

const link = createHttpLink({
  uri: 'https://gateway.myapp.com/graphql',
});
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(results.length > 0, "Should detect createHttpLink");
    assert.ok(
      results.some((r) => r.type === "graphql" && r.name === "gateway.myapp.com"),
      "Should extract hostname from HttpLink URI"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects urql createClient", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "urql.ts",
      `
import { createClient } from 'urql';

const client = createClient({
  url: 'https://graphql.service.io/v1/graphql',
});
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(results.length > 0, "Should detect urql createClient");
    assert.ok(
      results.some((r) => r.type === "graphql" && r.name === "graphql.service.io"),
      "Should extract hostname from urql URL"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects graphql-request GraphQLClient", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "gql-request.ts",
      `
import { GraphQLClient } from 'graphql-request';

const client = new GraphQLClient('https://hasura.example.com/v1/graphql');
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(results.length > 0, "Should detect GraphQLClient");
    assert.ok(
      results.some((r) => r.type === "graphql" && r.name === "hasura.example.com"),
      "Should extract hostname from GraphQLClient URL"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("skips relative GraphQL URLs", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "relative.ts",
      `
import { GraphQLClient } from 'graphql-request';

const client = new GraphQLClient('/api/graphql');
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.equal(results.length, 0, "Should skip relative URLs");

    fs.rmSync(dir, { recursive: true });
  });

  it("deduplicates same GraphQL URL from same source", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "dupes.ts",
      `
const client1 = new GraphQLClient('https://api.example.com/graphql');
const client2 = new GraphQLClient('https://api.example.com/graphql');
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.equal(
      results.filter((r) => r.type === "graphql").length,
      1,
      "Should deduplicate same URL from same source"
    );

    fs.rmSync(dir, { recursive: true });
  });

  // --- OpenAPI tests ---

  it("detects OpenAPI 3.x YAML spec with servers", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "openapi.yaml",
      `
openapi: "3.0.0"
info:
  title: User Service API
  version: "1.0.0"
servers:
  - url: https://users.api.example.com/v1
paths:
  /users:
    get:
      summary: List users
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(results.length > 0, "Should detect OpenAPI spec");
    assert.ok(
      results.some((r) => r.type === "openapi" && r.name === "user-service-api"),
      "Should extract title as service name"
    );
    assert.ok(
      results.some((r) => r.type === "openapi" && r.name === "users.api.example.com"),
      "Should extract server URL hostname"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Swagger 2.x JSON spec with host", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "swagger.json",
      JSON.stringify({
        swagger: "2.0",
        info: { title: "Payment Gateway", version: "1.0" },
        host: "payments.example.com:8080",
        basePath: "/api/v1",
        paths: {},
      })
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(results.length > 0, "Should detect Swagger spec");
    assert.ok(
      results.some((r) => r.type === "openapi" && r.name === "payment-gateway"),
      "Should extract title as service name"
    );
    assert.ok(
      results.some((r) => r.type === "openapi" && r.name === "payments.example.com"),
      "Should extract host (without port) as service name"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects external $ref references", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "openapi.yml",
      `
openapi: "3.0.0"
info:
  title: Gateway API
  version: "1.0.0"
paths:
  /users:
    get:
      responses:
        "200":
          content:
            application/json:
              schema:
                $ref: "./user-service.yaml#/components/schemas/User"
  /orders:
    get:
      responses:
        "200":
          content:
            application/json:
              schema:
                $ref: "https://specs.example.com/order-api.json#/definitions/Order"
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.ok(
      results.some((r) => r.type === "openapi" && r.name === "user-service"),
      "Should extract service name from file-based $ref"
    );
    assert.ok(
      results.some((r) => r.type === "openapi" && r.name === "specs.example.com"),
      "Should extract hostname from URL-based $ref"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("ignores internal $ref references", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "openapi.json",
      JSON.stringify({
        openapi: "3.0.0",
        info: { title: "Test API", version: "1.0" },
        paths: {
          "/test": {
            get: {
              responses: {
                "200": {
                  content: {
                    "application/json": {
                      schema: { $ref: "#/components/schemas/Test" },
                    },
                  },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            Test: { type: "object" },
          },
        },
      })
    );

    const results = detectGraphqlOpenapiServices([file]);

    // Should only have the title-derived name, no $ref services
    assert.ok(
      !results.some((r) => r.name.startsWith("#")),
      "Should not include internal $ref references"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("only scans recognized OpenAPI filenames", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "config.yaml",
      `
openapi: "3.0.0"
info:
  title: Hidden API
  version: "1.0.0"
servers:
  - url: https://hidden.api.com
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.equal(
      results.filter((r) => r.type === "openapi").length,
      0,
      "Should not scan non-OpenAPI-named YAML files"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("returns empty array for files with no GraphQL or OpenAPI usage", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "utils.ts",
      `
export function add(a: number, b: number): number {
  return a + b;
}
`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.equal(results.length, 0, "Should return empty array");

    fs.rmSync(dir, { recursive: true });
  });

  it("handles unreadable files gracefully", () => {
    const results = detectGraphqlOpenapiServices(["/nonexistent/openapi.yaml"]);
    assert.equal(results.length, 0, "Should return empty for unreadable files");
  });

  it("handles malformed YAML/JSON specs gracefully", () => {
    const dir = createTempDir();
    const file = writeFile(dir, "openapi.yaml", "{{invalid yaml: [}");

    const results = detectGraphqlOpenapiServices([file]);

    assert.equal(results.length, 0, "Should handle malformed specs gracefully");

    fs.rmSync(dir, { recursive: true });
  });

  it("only scans source file extensions for GraphQL clients", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "data.json",
      `{ "client": "new GraphQLClient('https://api.com/graphql')" }`
    );

    const results = detectGraphqlOpenapiServices([file]);

    assert.equal(
      results.filter((r) => r.type === "graphql").length,
      0,
      "Should skip non-source files for GraphQL client patterns"
    );

    fs.rmSync(dir, { recursive: true });
  });
});
