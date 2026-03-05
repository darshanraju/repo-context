import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  checkServicePath,
  checkEndpointInRepo,
  validateManifest,
  printReport,
} from "./doctor.js";
import type { BasicManifest, DetailedManifest } from "../manifest.js";
import type { DoctorReport } from "./doctor.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "doctor-test-"));
}

describe("checkServicePath", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("returns ok for a valid directory path", () => {
    const result = checkServicePath("auth", tempDir);
    assert.equal(result.status, "ok");
    assert.equal(result.name, "auth");
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.warnings, []);
  });

  it("returns fail when path does not exist", () => {
    const result = checkServicePath("auth", "/nonexistent/path/xyz");
    assert.equal(result.status, "fail");
    assert.equal(result.issues.length, 1);
    assert.ok(result.issues[0].includes("path does not exist"));
    assert.deepEqual(result.warnings, []);
  });

  it("returns fail when path is a file, not a directory", () => {
    const filePath = path.join(tempDir, "not-a-dir.txt");
    fs.writeFileSync(filePath, "hello", "utf-8");

    const result = checkServicePath("auth", filePath);
    assert.equal(result.status, "fail");
    assert.equal(result.issues.length, 1);
    assert.ok(result.issues[0].includes("path is not a directory"));
    assert.deepEqual(result.warnings, []);
  });

  it("returns fail when path is empty", () => {
    const result = checkServicePath("auth", "");
    assert.equal(result.status, "fail");
    assert.equal(result.issues.length, 1);
    assert.ok(result.issues[0].includes("path is empty"));
    assert.deepEqual(result.warnings, []);
  });
});

describe("checkEndpointInRepo", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("returns true when endpoint path is found in source files", () => {
    fs.writeFileSync(
      path.join(tempDir, "routes.ts"),
      'app.get("/api/users", handler);',
      "utf-8"
    );

    const result = checkEndpointInRepo(tempDir, "https://user-service.example.com/api/users");
    assert.equal(result, true);
  });

  it("returns false when endpoint path is not found in source files", () => {
    fs.writeFileSync(
      path.join(tempDir, "routes.ts"),
      'app.get("/api/products", handler);',
      "utf-8"
    );

    const result = checkEndpointInRepo(tempDir, "https://user-service.example.com/api/users");
    assert.equal(result, false);
  });

  it("returns true for non-URL endpoints (env var names)", () => {
    const result = checkEndpointInRepo(tempDir, "USER_SERVICE_URL");
    assert.equal(result, true);
  });

  it("returns true for root path endpoints", () => {
    const result = checkEndpointInRepo(tempDir, "https://service.example.com/");
    assert.equal(result, true);
  });

  it("skips node_modules directories", () => {
    const nmDir = path.join(tempDir, "node_modules");
    fs.mkdirSync(nmDir, { recursive: true });
    fs.writeFileSync(
      path.join(nmDir, "routes.ts"),
      'app.get("/api/users", handler);',
      "utf-8"
    );

    const result = checkEndpointInRepo(tempDir, "https://user-service.example.com/api/users");
    assert.equal(result, false);
  });

  it("searches nested directories", () => {
    const srcDir = path.join(tempDir, "src", "routes");
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(
      path.join(srcDir, "users.ts"),
      'router.post("/api/users", createUser);',
      "utf-8"
    );

    const result = checkEndpointInRepo(tempDir, "https://user-service.example.com/api/users");
    assert.equal(result, true);
  });
});

describe("validateManifest", () => {
  let tempDir: string;
  let tempDir2: string;

  beforeEach(() => {
    tempDir = createTempDir();
    tempDir2 = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.rmSync(tempDir2, { recursive: true, force: true });
  });

  it("returns all passed for valid basic manifest", () => {
    const manifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: tempDir, hasClaudeMd: false },
        user: { path: tempDir2, hasClaudeMd: false },
      },
    };

    const report = validateManifest(manifest);
    assert.equal(report.allPassed, true);
    assert.equal(report.checks.length, 2);
    assert.ok(report.checks.every((c) => c.status === "ok"));
    // No CLAUDE.md in temp dirs, so each should have a warning
    for (const check of report.checks) {
      assert.ok(check.warnings.length > 0);
      assert.ok(check.warnings[0].includes("no CLAUDE.md"));
    }
  });

  it("detects invalid paths in basic manifest", () => {
    const manifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: tempDir, hasClaudeMd: false },
        payments: { path: "/nonexistent/path", hasClaudeMd: false },
      },
    };

    const report = validateManifest(manifest);
    assert.equal(report.allPassed, false);
    assert.equal(report.checks.length, 2);

    const authCheck = report.checks.find((c) => c.name === "auth");
    assert.equal(authCheck?.status, "ok");

    const paymentsCheck = report.checks.find((c) => c.name === "payments");
    assert.equal(paymentsCheck?.status, "fail");
  });

  it("checks endpoints in detailed mode", () => {
    fs.writeFileSync(
      path.join(tempDir, "routes.ts"),
      'app.get("/api/users", handler);',
      "utf-8"
    );

    const manifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: tempDir,
          hasClaudeMd: false,
          endpoints: ["https://user-service.example.com/api/users"],
          sources: ["/app/client.ts"],
        },
      },
    };

    const report = validateManifest(manifest);
    assert.equal(report.allPassed, true);
  });

  it("reports failed endpoints in detailed mode", () => {
    fs.writeFileSync(
      path.join(tempDir, "routes.ts"),
      'app.get("/api/products", handler);',
      "utf-8"
    );

    const manifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: tempDir,
          hasClaudeMd: false,
          endpoints: ["https://user-service.example.com/api/users"],
          sources: ["/app/client.ts"],
        },
      },
    };

    const report = validateManifest(manifest);
    assert.equal(report.allPassed, false);

    const userCheck = report.checks.find((c) => c.name === "user");
    assert.equal(userCheck?.status, "fail");
    assert.ok(userCheck?.issues.some((i) => i.includes("endpoint not found")));
  });

  it("handles empty manifest", () => {
    const manifest: BasicManifest = {
      mode: "basic",
      services: {},
    };

    const report = validateManifest(manifest);
    assert.equal(report.allPassed, true);
    assert.equal(report.checks.length, 0);
  });

  it("skips endpoint checks when path validation fails", () => {
    const manifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/nonexistent/path",
          hasClaudeMd: false,
          endpoints: ["https://user-service.example.com/api/users"],
          sources: ["/app/client.ts"],
        },
      },
    };

    const report = validateManifest(manifest);
    assert.equal(report.allPassed, false);

    const userCheck = report.checks.find((c) => c.name === "user");
    assert.equal(userCheck?.status, "fail");
    // Should only have path issue, not endpoint issue
    assert.equal(userCheck?.issues.length, 1);
    assert.ok(userCheck?.issues[0].includes("path does not exist"));
  });
});

describe("CLAUDE.md warnings in validateManifest", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("adds warning when service has hasClaudeMd false", () => {
    const manifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: tempDir, hasClaudeMd: false },
      },
    };

    const report = validateManifest(manifest);

    assert.equal(report.allPassed, true); // warnings don't fail
    const authCheck = report.checks.find((c) => c.name === "auth");
    assert.equal(authCheck?.status, "ok");
    assert.ok(authCheck!.warnings.length > 0);
    assert.ok(authCheck!.warnings[0].includes("no CLAUDE.md"));
  });

  it("does not warn when service has hasClaudeMd true", () => {
    fs.writeFileSync(path.join(tempDir, "CLAUDE.md"), "# Context", "utf-8");
    const manifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: tempDir, hasClaudeMd: true },
      },
    };

    const report = validateManifest(manifest);

    const authCheck = report.checks.find((c) => c.name === "auth");
    assert.equal(authCheck!.warnings.length, 0);
  });
});

describe("printReport", () => {
  it("prints OK for passing services", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const report: DoctorReport = {
      checks: [{ name: "auth", status: "ok", issues: [], warnings: [] }],
      allPassed: true,
    };
    printReport(report);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("auth: OK")));
    assert.ok(logs.some((l) => l.includes("All checks passed")));
  });

  it("prints FAIL with issue details for failing services", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const report: DoctorReport = {
      checks: [
        {
          name: "payments",
          status: "fail",
          issues: ["path does not exist: /nonexistent"],
          warnings: [],
        },
      ],
      allPassed: false,
    };
    printReport(report);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("payments: FAIL")));
    assert.ok(logs.some((l) => l.includes("path does not exist")));
    assert.ok(logs.some((l) => l.includes("1 service(s) failed")));
  });

  it("prints mixed results for partial failures", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const report: DoctorReport = {
      checks: [
        { name: "auth", status: "ok", issues: [], warnings: [] },
        {
          name: "payments",
          status: "fail",
          issues: ["path does not exist: /nonexistent"],
          warnings: [],
        },
      ],
      allPassed: false,
    };
    printReport(report);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("auth: OK")));
    assert.ok(logs.some((l) => l.includes("payments: FAIL")));
    assert.ok(logs.some((l) => l.includes("1 service(s) failed")));
  });

  it("prints WARN for services with warnings but ok status", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const report: DoctorReport = {
      checks: [{
        name: "payments",
        status: "ok",
        issues: [],
        warnings: ["no CLAUDE.md found at /repos/payments/CLAUDE.md"],
      }],
      allPassed: true,
    };
    printReport(report);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("payments: WARN")));
    assert.ok(logs.some((l) => l.includes("no CLAUDE.md")));
    assert.ok(logs.some((l) => l.includes("All checks passed")));
  });
});
