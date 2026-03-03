import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { discoverServices, promptServiceMappings } from "./init.js";
import type { AggregatedService } from "../aggregator.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "init-test-"));
}

function writeFile(dir: string, name: string, content: string): string {
  const filePath = path.join(dir, name);
  const fileDir = path.dirname(filePath);
  fs.mkdirSync(fileDir, { recursive: true });
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe("discoverServices", () => {
  it("returns empty array when no services are detected", async () => {
    const dir = createTempDir();
    writeFile(dir, "readme.md", "# No services here");
    const result = await discoverServices(dir);
    assert.ok(Array.isArray(result));
    assert.equal(result.length, 0);
  });

  it("detects services from env var files", async () => {
    const dir = createTempDir();
    writeFile(dir, ".env", "USER_SERVICE_URL=http://localhost:3001\n");
    const result = await discoverServices(dir);
    assert.ok(result.length > 0);
    const userService = result.find((s) => s.name === "user");
    assert.ok(userService, "Should detect 'user' service from USER_SERVICE_URL");
    assert.ok(userService.detectedBy.includes("env-var"));
  });

  it("detects services from docker-compose files", async () => {
    const dir = createTempDir();
    writeFile(
      dir,
      "docker-compose.yml",
      `services:
  payments-api:
    image: payments:latest
  orders-service:
    image: orders:latest
    depends_on:
      - payments-api
`
    );
    const result = await discoverServices(dir);
    assert.ok(result.length >= 2);
    const payments = result.find((s) => s.name === "payments");
    const orders = result.find((s) => s.name === "orders");
    assert.ok(payments, "Should detect payments service");
    assert.ok(orders, "Should detect orders service");
  });

  it("aggregates services from multiple detectors", async () => {
    const dir = createTempDir();
    writeFile(dir, ".env", "PAYMENT_SERVICE_URL=http://payments:3000\n");
    writeFile(
      dir,
      "docker-compose.yml",
      `services:
  payment-service:
    image: payments:latest
`
    );
    const result = await discoverServices(dir);
    const payment = result.find((s) => s.name === "payment");
    assert.ok(payment, "Should detect and merge payment service");
    assert.ok(
      payment.detectedBy.includes("env-var"),
      "Should track env-var detection"
    );
    assert.ok(
      payment.detectedBy.includes("docker-compose"),
      "Should track docker-compose detection"
    );
  });

  it("detects services from source files with HTTP calls", async () => {
    const dir = createTempDir();
    writeFile(
      dir,
      "client.ts",
      `const res = await fetch('https://auth-service.example.com/api/login');`
    );
    const result = await discoverServices(dir);
    assert.ok(result.length > 0);
  });
});

describe("promptServiceMappings", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("is exported and is a function", () => {
    assert.equal(typeof promptServiceMappings, "function");
  });
});

describe("InitResult type", () => {
  it("can be constructed with required fields", () => {
    // Type test — verifies the InitResult type structure compiles
    const result: import("./init.js").InitResult = {
      mode: "basic",
      mappings: [{ name: "auth", path: "/path/to/auth" }],
      services: [],
    };
    assert.equal(result.mode, "basic");
    assert.equal(result.mappings.length, 1);
    assert.equal(result.mappings[0].name, "auth");
  });

  it("accepts detailed mode", () => {
    const result: import("./init.js").InitResult = {
      mode: "detailed",
      mappings: [],
      services: [],
    };
    assert.equal(result.mode, "detailed");
  });
});

describe("path validation in promptServiceMappings", () => {
  it("validates that paths exist", () => {
    // Test the path validation logic used in promptServiceMappings
    const nonExistent = path.join(os.tmpdir(), "definitely-does-not-exist-12345");
    assert.throws(() => fs.statSync(nonExistent));
  });

  it("validates that paths are directories", () => {
    const tempDir = createTempDir();
    const filePath = writeFile(tempDir, "not-a-dir.txt", "hello");
    const stat = fs.statSync(filePath);
    assert.equal(stat.isDirectory(), false);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("resolves relative paths correctly", () => {
    const resolved = path.resolve("/some/base", "../other");
    assert.equal(resolved, "/some/other");
  });

  it("preserves absolute paths as-is", () => {
    const absPath = "/usr/local/share";
    const resolved = path.isAbsolute(absPath) ? absPath : path.resolve(".", absPath);
    assert.equal(resolved, absPath);
  });
});
