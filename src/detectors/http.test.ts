import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { detectHttpServices } from "./http.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "http-detector-"));
}

function writeFile(dir: string, name: string, content: string): string {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe("detectHttpServices", () => {
  it("detects fetch() calls with URL strings", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "api.ts",
      `
const res = await fetch('https://user-service.example.com/api/users');
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length > 0, "Should detect at least one service");
    assert.equal(results[0].type, "http");
    assert.ok(
      results[0].url.includes("user-service.example.com"),
      "Should extract the URL"
    );
    assert.equal(results[0].source, file);

    fs.rmSync(dir, { recursive: true });
  });

  it("detects axios calls", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "service.ts",
      `
import axios from 'axios';
const data = await axios.get('https://payments.api.com/charges');
await axios.post('https://payments.api.com/refunds', { id: 123 });
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length >= 2, "Should detect both axios calls");
    assert.ok(
      results.every((r) => r.type === "http"),
      "All should have type http"
    );
    assert.ok(
      results.some((r) => r.url.includes("payments.api.com")),
      "Should extract payments URL"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects got and superagent patterns", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "client.ts",
      `
import got from 'got';
const resp = await got('https://inventory.internal/items');

import superagent from 'superagent';
superagent.get('https://orders.internal/list');
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length >= 2, "Should detect got and superagent calls");
    assert.ok(
      results.some((r) => r.url.includes("inventory.internal")),
      "Should detect got URL"
    );
    assert.ok(
      results.some((r) => r.url.includes("orders.internal")),
      "Should detect superagent URL"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects http.get/post/put/delete patterns", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "node-http.ts",
      `
import http from 'http';
http.get('http://auth-service:3000/verify');
http.request('http://notifications:8080/send', { method: 'POST' });
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length >= 1, "Should detect http module calls");
    assert.ok(
      results.some((r) => r.url.includes("auth-service")),
      "Should detect auth-service URL"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects Python requests patterns", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "client.py",
      `
import requests
resp = requests.get('https://users.api.internal/profile')
requests.post('https://email-service.internal/send', json=data)
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length >= 2, "Should detect Python requests calls");
    assert.ok(
      results.some((r) => r.url.includes("users.api.internal")),
      "Should detect users URL"
    );
    assert.ok(
      results.some((r) => r.url.includes("email-service.internal")),
      "Should detect email-service URL"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("extracts base URL from template literals", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "template.ts",
      `
const url = \`https://billing.example.com/api/\${userId}/invoices\`;
fetch(url);
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length > 0, "Should detect template literal URL");
    assert.ok(
      results.some((r) => r.url.includes("billing.example.com")),
      "Should extract base URL from template literal"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("detects URL construction from environment variables", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "env-url.ts",
      `
fetch(process.env.USER_SERVICE_URL + '/api/users');
axios.get(\`\${process.env.PAYMENT_API_BASE}/charges\`);
`
    );

    const results = detectHttpServices([file]);

    assert.ok(results.length >= 2, "Should detect env var URL constructions");
    assert.ok(
      results.some(
        (r) =>
          r.url.includes("USER_SERVICE_URL") ||
          r.url.includes("process.env.USER_SERVICE_URL")
      ),
      "Should reference the env var"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("does not flag internal/relative URLs", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "internal.ts",
      `
fetch('/api/local-endpoint');
axios.get('/users/me');
fetch('./relative/path');
`
    );

    const results = detectHttpServices([file]);

    assert.equal(results.length, 0, "Should not flag relative/internal URLs");

    fs.rmSync(dir, { recursive: true });
  });

  it("returns empty array for files with no HTTP calls", () => {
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

    const results = detectHttpServices([file]);

    assert.equal(results.length, 0, "Should return empty array");

    fs.rmSync(dir, { recursive: true });
  });

  it("only scans source file types", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "data.json",
      `{ "url": "https://external.api.com/data" }`
    );

    const results = detectHttpServices([file]);

    assert.equal(results.length, 0, "Should skip non-source files");

    fs.rmSync(dir, { recursive: true });
  });

  it("deduplicates identical URL+source combinations", () => {
    const dir = createTempDir();
    const file = writeFile(
      dir,
      "dupe.ts",
      `
fetch('https://api.example.com/data');
fetch('https://api.example.com/data');
`
    );

    const results = detectHttpServices([file]);

    assert.equal(
      results.length,
      1,
      "Should deduplicate identical URL+source"
    );

    fs.rmSync(dir, { recursive: true });
  });

  it("handles unreadable files gracefully", () => {
    const results = detectHttpServices(["/nonexistent/file.ts"]);

    assert.equal(results.length, 0, "Should return empty for unreadable files");
  });
});
