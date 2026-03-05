import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { readManifest, computeDiff, hasChanges, printDiffReport } from "./scan.js";
import { writeManifest, buildManifest } from "../manifest.js";
import type { Manifest, BasicManifest, DetailedManifest } from "../manifest.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "scan-test-"));
}

describe("readManifest", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("returns null when .repomesh.json does not exist", () => {
    const result = readManifest(tempDir);
    assert.equal(result, null);
  });

  it("reads and parses existing .repomesh.json", () => {
    const manifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
      },
    };
    fs.writeFileSync(
      path.join(tempDir, ".repomesh.json"),
      JSON.stringify(manifest, null, 2),
      "utf-8"
    );

    const result = readManifest(tempDir);
    assert.deepEqual(result, manifest);
  });

  it("reads detailed mode manifests", () => {
    const manifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user",
          hasClaudeMd: false,
          endpoints: ["https://user.example.com/api"],
          sources: ["/app/client.ts"],
        },
      },
    };
    fs.writeFileSync(
      path.join(tempDir, ".repomesh.json"),
      JSON.stringify(manifest, null, 2),
      "utf-8"
    );

    const result = readManifest(tempDir);
    assert.deepEqual(result, manifest);
  });
});

describe("computeDiff", () => {
  it("detects added services", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: false } },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
        payments: { path: "/repos/payments", hasClaudeMd: false },
      },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.deepEqual(diff.added, ["payments"]);
    assert.deepEqual(diff.removed, []);
    assert.equal(diff.changedEndpoints.size, 0);
    assert.equal(diff.claudeMdChanged.size, 0);
  });

  it("detects removed services", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
        payments: { path: "/repos/payments", hasClaudeMd: false },
      },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: false } },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, ["payments"]);
    assert.equal(diff.changedEndpoints.size, 0);
    assert.equal(diff.claudeMdChanged.size, 0);
  });

  it("detects both added and removed services", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: false } },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: { payments: { path: "/repos/payments", hasClaudeMd: false } },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.deepEqual(diff.added, ["payments"]);
    assert.deepEqual(diff.removed, ["auth"]);
    assert.equal(diff.claudeMdChanged.size, 0);
  });

  it("detects no changes when manifests are identical", () => {
    const manifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: false } },
    };

    const diff = computeDiff(manifest, manifest);

    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
    assert.equal(diff.changedEndpoints.size, 0);
    assert.equal(diff.claudeMdChanged.size, 0);
  });

  it("detects added endpoints in detailed mode", () => {
    const oldManifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user",
          hasClaudeMd: false,
          endpoints: ["https://user.example.com/api"],
          sources: ["/app/client.ts"],
        },
      },
    };
    const newManifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user",
          hasClaudeMd: false,
          endpoints: [
            "https://user.example.com/api",
            "https://user.example.com/admin",
          ],
          sources: ["/app/client.ts"],
        },
      },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
    assert.equal(diff.changedEndpoints.size, 1);
    assert.equal(diff.claudeMdChanged.size, 0);
    const userChanges = diff.changedEndpoints.get("user");
    assert.deepEqual(userChanges?.added, ["https://user.example.com/admin"]);
    assert.deepEqual(userChanges?.removed, []);
  });

  it("detects removed endpoints in detailed mode", () => {
    const oldManifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user",
          hasClaudeMd: false,
          endpoints: [
            "https://user.example.com/api",
            "https://user.example.com/admin",
          ],
          sources: ["/app/client.ts"],
        },
      },
    };
    const newManifest: DetailedManifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user",
          hasClaudeMd: false,
          endpoints: ["https://user.example.com/api"],
          sources: ["/app/client.ts"],
        },
      },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.equal(diff.claudeMdChanged.size, 0);
    const userChanges = diff.changedEndpoints.get("user");
    assert.deepEqual(userChanges?.added, []);
    assert.deepEqual(userChanges?.removed, ["https://user.example.com/admin"]);
  });

  it("does not detect endpoint changes in basic mode", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: { user: { path: "/repos/user", hasClaudeMd: false } },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: { user: { path: "/repos/user", hasClaudeMd: false } },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.equal(diff.changedEndpoints.size, 0);
    assert.equal(diff.claudeMdChanged.size, 0);
  });

  it("handles empty manifests", () => {
    const oldManifest: BasicManifest = { mode: "basic", services: {} };
    const newManifest: BasicManifest = { mode: "basic", services: {} };

    const diff = computeDiff(oldManifest, newManifest);

    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
    assert.equal(diff.changedEndpoints.size, 0);
    assert.equal(diff.claudeMdChanged.size, 0);
  });

  it("detects CLAUDE.md added to a service", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: false } },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: true } },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.equal(diff.claudeMdChanged.size, 1);
    const change = diff.claudeMdChanged.get("auth");
    assert.deepEqual(change, { from: false, to: true });
  });

  it("detects CLAUDE.md removed from a service", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: true } },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: false } },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.equal(diff.claudeMdChanged.size, 1);
    const change = diff.claudeMdChanged.get("auth");
    assert.deepEqual(change, { from: true, to: false });
  });

  it("does not report CLAUDE.md change when unchanged", () => {
    const oldManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: true } },
    };
    const newManifest: BasicManifest = {
      mode: "basic",
      services: { auth: { path: "/repos/auth", hasClaudeMd: true } },
    };

    const diff = computeDiff(oldManifest, newManifest);

    assert.equal(diff.claudeMdChanged.size, 0);
  });
});

describe("hasChanges", () => {
  it("returns false when no changes", () => {
    const diff = { added: [], removed: [], changedEndpoints: new Map(), claudeMdChanged: new Map() };
    assert.equal(hasChanges(diff), false);
  });

  it("returns true when services added", () => {
    const diff = { added: ["auth"], removed: [], changedEndpoints: new Map(), claudeMdChanged: new Map() };
    assert.equal(hasChanges(diff), true);
  });

  it("returns true when services removed", () => {
    const diff = { added: [], removed: ["auth"], changedEndpoints: new Map(), claudeMdChanged: new Map() };
    assert.equal(hasChanges(diff), true);
  });

  it("returns true when endpoints changed", () => {
    const changedEndpoints = new Map([
      ["user", { added: ["/new"], removed: [] }],
    ]);
    const diff = { added: [], removed: [], changedEndpoints, claudeMdChanged: new Map() };
    assert.equal(hasChanges(diff), true);
  });

  it("returns true when claudeMdChanged has entries", () => {
    const claudeMdChanged = new Map([["auth", { from: false, to: true }]]);
    const diff = { added: [], removed: [], changedEndpoints: new Map(), claudeMdChanged };
    assert.equal(hasChanges(diff), true);
  });
});

describe("printDiffReport", () => {
  it("prints added services", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const diff = { added: ["payments"], removed: [], changedEndpoints: new Map(), claudeMdChanged: new Map() };
    printDiffReport(diff);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("Added services")));
    assert.ok(logs.some((l) => l.includes("+ payments")));
  });

  it("prints removed services", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const diff = { added: [], removed: ["auth"], changedEndpoints: new Map(), claudeMdChanged: new Map() };
    printDiffReport(diff);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("Removed services")));
    assert.ok(logs.some((l) => l.includes("- auth")));
  });

  it("prints changed endpoints", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const changedEndpoints = new Map([
      ["user", { added: ["/new-endpoint"], removed: ["/old-endpoint"] }],
    ]);
    const diff = { added: [], removed: [], changedEndpoints, claudeMdChanged: new Map() };
    printDiffReport(diff);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("Changed endpoints")));
    assert.ok(logs.some((l) => l.includes("+ /new-endpoint")));
    assert.ok(logs.some((l) => l.includes("- /old-endpoint")));
  });

  it("prints CLAUDE.md status changes", () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (msg: string) => logs.push(msg);

    const claudeMdChanged = new Map([
      ["auth", { from: false, to: true }],
      ["payments", { from: true, to: false }],
    ]);
    const diff = { added: [], removed: [], changedEndpoints: new Map(), claudeMdChanged };
    printDiffReport(diff);

    console.log = originalLog;

    assert.ok(logs.some((l) => l.includes("auth") && l.includes("CLAUDE.md added")));
    assert.ok(logs.some((l) => l.includes("payments") && l.includes("CLAUDE.md removed")));
  });
});
