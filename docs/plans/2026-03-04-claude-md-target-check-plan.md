# CLAUDE.md Target Check + Cross-Repo Skill Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Detect whether target repos have a CLAUDE.md file, surface that info across all commands and output files, and auto-install a cross-repo context skill.

**Architecture:** Add `hasClaudeMd` boolean to manifest types, check via `fs.existsSync` during `buildManifest`, thread through output generators and all three commands. Skill file written as static markdown to `.claude/skills/`.

**Tech Stack:** Node.js, TypeScript, node:test, node:fs, node:path

---

### Task 1: Add `hasClaudeMd` to manifest types and `buildManifest`

**Files:**
- Modify: `src/manifest.ts:6-14` (type definitions)
- Modify: `src/manifest.ts:68-95` (buildManifest function)
- Test: `src/manifest.test.ts`

**Step 1: Write the failing tests**

Add to `src/manifest.test.ts` inside the `buildManifest` describe block:

```typescript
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
```

**Step 2: Run tests to verify they fail**

Run: `node --import tsx --test src/manifest.test.ts`
Expected: FAIL — `hasClaudeMd` property doesn't exist on service entries

**Step 3: Update types in manifest.ts**

In `src/manifest.ts`, update the interfaces:

```typescript
export interface BasicServiceEntry {
  path: string;
  hasClaudeMd: boolean;
}

export interface DetailedServiceEntry {
  path: string;
  hasClaudeMd: boolean;
  endpoints: string[];
  sources: string[];
}
```

**Step 4: Update `buildManifest` to check for CLAUDE.md**

In the basic mode branch of `buildManifest`:

```typescript
if (mode === "basic") {
  const serviceEntries: Record<string, BasicServiceEntry> = {};
  for (const mapping of mappings) {
    const hasClaudeMd = fs.existsSync(path.join(mapping.path, "CLAUDE.md"));
    serviceEntries[mapping.name] = { path: mapping.path, hasClaudeMd };
  }
  return { mode: "basic", services: serviceEntries };
}
```

In the detailed mode branch:

```typescript
serviceEntries[mapping.name] = {
  path: mapping.path,
  hasClaudeMd: fs.existsSync(path.join(mapping.path, "CLAUDE.md")),
  endpoints,
  sources,
};
```

**Step 5: Run tests to verify they pass**

Run: `node --import tsx --test src/manifest.test.ts`
Expected: PASS

**Step 6: Fix existing tests that now need `hasClaudeMd`**

Existing tests use hardcoded manifest objects like `{ path: "/repos/auth" }`. These will now fail type checks but still work at runtime since `hasClaudeMd` is just a boolean field. However, `buildManifest` tests that assert `deepEqual` on the output will fail because the output now includes `hasClaudeMd`.

Update the existing `buildManifest` tests to expect `hasClaudeMd: false` in their assertions (since their paths like `/repos/auth-service` don't actually exist on disk, `fs.existsSync` returns false).

For example, the first test's assertion becomes:

```typescript
assert.deepEqual(manifest.services, {
  auth: { path: "/repos/auth-service", hasClaudeMd: false },
  payments: { path: "/repos/payments", hasClaudeMd: false },
});
```

Do this for all `buildManifest` tests that use `deepEqual`.

**Step 7: Run full test suite**

Run: `node --import tsx --test 'src/**/*.test.ts'`
Expected: Some tests in other files (claude-md.test.ts, cursorrules.test.ts, scan.test.ts, doctor.test.ts) may fail due to type mismatches in hardcoded manifest literals that now require `hasClaudeMd`. Fix these by adding `hasClaudeMd: false` (or `true` where testing that case) to all hardcoded manifest objects across test files.

**Step 8: Commit**

```bash
git add src/manifest.ts src/manifest.test.ts
git commit -m "feat: add hasClaudeMd to manifest types and buildManifest"
```

---

### Task 2: Update `generateClaudeBlock` to show context file

**Files:**
- Modify: `src/claude-md.ts:27-49` (generation logic)
- Test: `src/claude-md.test.ts`

**Step 1: Write the failing tests**

Add to `src/claude-md.test.ts` inside the `generateClaudeBlock` describe block:

```typescript
it("includes context file line when hasClaudeMd is true in basic mode", () => {
  const manifest: Manifest = {
    mode: "basic",
    services: {
      auth: { path: "/repos/auth-service", hasClaudeMd: true },
    },
  };

  const block = generateClaudeBlock(manifest);

  assert.ok(block.includes("**Context file:**"));
  assert.ok(block.includes("`/repos/auth-service/CLAUDE.md`"));
});

it("does not include context file line when hasClaudeMd is false", () => {
  const manifest: Manifest = {
    mode: "basic",
    services: {
      auth: { path: "/repos/auth-service", hasClaudeMd: false },
    },
  };

  const block = generateClaudeBlock(manifest);

  assert.ok(!block.includes("Context file"));
});

it("includes context file line in detailed mode when hasClaudeMd is true", () => {
  const manifest: Manifest = {
    mode: "detailed",
    services: {
      user: {
        path: "/repos/user-service",
        hasClaudeMd: true,
        endpoints: ["https://user.example.com/api"],
        sources: ["/app/client.ts"],
      },
    },
  };

  const block = generateClaudeBlock(manifest);

  assert.ok(block.includes("**Context file:**"));
  assert.ok(block.includes("`/repos/user-service/CLAUDE.md`"));
  // Context file should appear before endpoints
  const contextIdx = block.indexOf("Context file");
  const endpointsIdx = block.indexOf("Endpoints");
  assert.ok(contextIdx < endpointsIdx);
});
```

**Step 2: Run tests to verify they fail**

Run: `node --import tsx --test src/claude-md.test.ts`
Expected: FAIL — "Context file" not found in output

**Step 3: Update `generateClaudeBlock` in claude-md.ts**

After the path line (`lines.push(\`- **Path:** \`${entry.path}\`\``);`), add:

```typescript
if (entry.hasClaudeMd) {
  lines.push(`- **Context file:** \`${entry.path}/CLAUDE.md\``);
}
```

**Step 4: Run tests to verify they pass**

Run: `node --import tsx --test src/claude-md.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/claude-md.ts src/claude-md.test.ts
git commit -m "feat: show context file path in CLAUDE.md when target has CLAUDE.md"
```

---

### Task 3: Update `generateCursorrulesBlock` to show context file

**Files:**
- Modify: `src/cursorrules.ts:30-51` (generation logic)
- Test: `src/cursorrules.test.ts`

**Step 1: Write the failing tests**

Add to `src/cursorrules.test.ts` inside the `generateCursorrulesBlock` describe block:

```typescript
it("includes context file line when hasClaudeMd is true in basic mode", () => {
  const manifest: Manifest = {
    mode: "basic",
    services: {
      auth: { path: "/repos/auth-service", hasClaudeMd: true },
    },
  };

  const block = generateCursorrulesBlock(manifest);

  assert.ok(block.includes("Context file:"));
  assert.ok(block.includes("/repos/auth-service/CLAUDE.md"));
});

it("does not include context file line when hasClaudeMd is false", () => {
  const manifest: Manifest = {
    mode: "basic",
    services: {
      auth: { path: "/repos/auth-service", hasClaudeMd: false },
    },
  };

  const block = generateCursorrulesBlock(manifest);

  assert.ok(!block.includes("Context file"));
});
```

**Step 2: Run tests to verify they fail**

Run: `node --import tsx --test src/cursorrules.test.ts`
Expected: FAIL

**Step 3: Update `generateCursorrulesBlock` in cursorrules.ts**

After the path line (`lines.push(\`# Path: ${entry.path}\`);`), add:

```typescript
if (entry.hasClaudeMd) {
  lines.push(`# Context file: ${entry.path}/CLAUDE.md`);
}
```

**Step 4: Run tests to verify they pass**

Run: `node --import tsx --test src/cursorrules.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/cursorrules.ts src/cursorrules.test.ts
git commit -m "feat: show context file path in .cursorrules when target has CLAUDE.md"
```

---

### Task 4: Update doctor to warn on missing CLAUDE.md

**Files:**
- Modify: `src/commands/doctor.ts:6-15` (ServiceCheck type + new warning type)
- Modify: `src/commands/doctor.ts:134-164` (validateManifest)
- Modify: `src/commands/doctor.ts:169-191` (printReport)
- Test: `src/commands/doctor.test.ts`

**Step 1: Write the failing tests**

Add to `src/commands/doctor.test.ts`:

```typescript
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
    assert.ok(authCheck?.warnings.length > 0);
    assert.ok(authCheck?.warnings[0].includes("no CLAUDE.md"));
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
    assert.equal(authCheck?.warnings.length, 0);
  });
});
```

Add a `printReport` test for warnings:

```typescript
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
```

**Step 2: Run tests to verify they fail**

Run: `node --import tsx --test src/commands/doctor.test.ts`
Expected: FAIL — `warnings` property doesn't exist

**Step 3: Update `ServiceCheck` type**

```typescript
export interface ServiceCheck {
  name: string;
  status: "ok" | "fail";
  issues: string[];
  warnings: string[];
}
```

**Step 4: Update `checkServicePath` to initialize warnings**

```typescript
export function checkServicePath(name: string, servicePath: string): ServiceCheck {
  const issues: string[] = [];

  if (!servicePath) {
    issues.push("path is empty");
  } else if (!fs.existsSync(servicePath)) {
    issues.push(`path does not exist: ${servicePath}`);
  } else {
    const stat = fs.statSync(servicePath);
    if (!stat.isDirectory()) {
      issues.push(`path is not a directory: ${servicePath}`);
    }
  }

  return {
    name,
    status: issues.length === 0 ? "ok" : "fail",
    issues,
    warnings: [],
  };
}
```

**Step 5: Update `validateManifest` to add CLAUDE.md warning**

After the existing endpoint checks (around line 155), add:

```typescript
// Check for CLAUDE.md presence
if (check.status === "ok" && !entry.hasClaudeMd) {
  check.warnings.push(
    `no CLAUDE.md found at ${entry.path}/CLAUDE.md`
  );
}
```

**Step 6: Update `printReport` to show warnings**

Update the loop in `printReport`:

```typescript
for (const check of report.checks) {
  if (check.status === "ok" && check.warnings.length === 0) {
    console.log(`  ${check.name}: OK`);
  } else if (check.status === "ok" && check.warnings.length > 0) {
    for (const warning of check.warnings) {
      console.log(`  ${check.name}: WARN — ${warning}`);
    }
  } else {
    for (const issue of check.issues) {
      console.log(`  ${check.name}: FAIL — ${issue}`);
    }
  }
}
```

**Step 7: Fix existing tests to include `warnings: []`**

Update all existing test assertions that check `ServiceCheck` objects to include `warnings: []`. For example, `checkServicePath` tests that use `deepEqual` on the result.

Also update existing `printReport` test mocks to include `warnings: []` in their `DoctorReport` check objects.

**Step 8: Run tests to verify they pass**

Run: `node --import tsx --test src/commands/doctor.test.ts`
Expected: PASS

**Step 9: Commit**

```bash
git add src/commands/doctor.ts src/commands/doctor.test.ts
git commit -m "feat: warn on missing CLAUDE.md in doctor command"
```

---

### Task 5: Update scan diff to detect CLAUDE.md changes

**Files:**
- Modify: `src/commands/scan.ts:11-15` (ScanDiff type)
- Modify: `src/commands/scan.ts:33-80` (computeDiff)
- Modify: `src/commands/scan.ts:85-87` (hasChanges)
- Modify: `src/commands/scan.ts:92-119` (printDiffReport)
- Test: `src/commands/scan.test.ts`

**Step 1: Write the failing tests**

Add to `src/commands/scan.test.ts` in the `computeDiff` describe block:

```typescript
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

  assert.deepEqual(diff.claudeMdChanged, new Map([["auth", { from: false, to: true }]]));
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

  assert.deepEqual(diff.claudeMdChanged, new Map([["auth", { from: true, to: false }]]));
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
```

Add to `hasChanges` describe block:

```typescript
it("returns true when claudeMdChanged has entries", () => {
  const claudeMdChanged = new Map([["auth", { from: false, to: true }]]);
  const diff = { added: [], removed: [], changedEndpoints: new Map(), claudeMdChanged };
  assert.equal(hasChanges(diff), true);
});
```

Add to `printDiffReport` describe block:

```typescript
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
```

**Step 2: Run tests to verify they fail**

Run: `node --import tsx --test src/commands/scan.test.ts`
Expected: FAIL — `claudeMdChanged` doesn't exist on ScanDiff

**Step 3: Update `ScanDiff` type**

```typescript
export interface ScanDiff {
  added: string[];
  removed: string[];
  changedEndpoints: Map<string, { added: string[]; removed: string[] }>;
  claudeMdChanged: Map<string, { from: boolean; to: boolean }>;
}
```

**Step 4: Update `computeDiff`**

Add at the end of `computeDiff`, before the return:

```typescript
// Check CLAUDE.md status changes
const claudeMdChanged = new Map<string, { from: boolean; to: boolean }>();
for (const name of newNames) {
  if (!oldNames.has(name)) continue;
  const oldEntry = oldManifest.services[name];
  const newEntry = newManifest.services[name];
  const oldHas = "hasClaudeMd" in oldEntry ? oldEntry.hasClaudeMd : false;
  const newHas = "hasClaudeMd" in newEntry ? newEntry.hasClaudeMd : false;
  if (oldHas !== newHas) {
    claudeMdChanged.set(name, { from: oldHas, to: newHas });
  }
}

return { added, removed, changedEndpoints, claudeMdChanged };
```

**Step 5: Update `hasChanges`**

```typescript
export function hasChanges(diff: ScanDiff): boolean {
  return diff.added.length > 0 || diff.removed.length > 0 || diff.changedEndpoints.size > 0 || diff.claudeMdChanged.size > 0;
}
```

**Step 6: Update `printDiffReport`**

Add at the end of `printDiffReport`:

```typescript
if (diff.claudeMdChanged.size > 0) {
  console.log("\nCLAUDE.md changes:");
  for (const [name, change] of diff.claudeMdChanged) {
    if (change.to) {
      console.log(`  ~ ${name}: CLAUDE.md added`);
    } else {
      console.log(`  ~ ${name}: CLAUDE.md removed`);
    }
  }
}
```

**Step 7: Fix existing tests to include `claudeMdChanged`**

Update all existing test objects that construct `ScanDiff` to include `claudeMdChanged: new Map()`. This affects tests in the `hasChanges` and `printDiffReport` describe blocks.

Also update existing `computeDiff` test assertions to check `diff.claudeMdChanged.size === 0` where applicable, and add `hasClaudeMd: false` to hardcoded manifest objects.

**Step 8: Run tests to verify they pass**

Run: `node --import tsx --test src/commands/scan.test.ts`
Expected: PASS

**Step 9: Commit**

```bash
git add src/commands/scan.ts src/commands/scan.test.ts
git commit -m "feat: detect CLAUDE.md status changes in scan diff"
```

---

### Task 6: Update init command to show CLAUDE.md status

**Files:**
- Modify: `src/commands/init.ts:146-150` (mapping display in initCommand)

**Step 1: Update the mapping display in `initCommand`**

In `src/commands/init.ts`, after `const manifest = buildManifest(mode, mappings, services);`, update the mapping display loop:

```typescript
console.log(`\nMapped ${mappings.length} service(s) in ${mode} mode.`);
for (const [name, entry] of Object.entries(manifest.services)) {
  const claudeStatus = entry.hasClaudeMd ? "(has CLAUDE.md)" : "(no CLAUDE.md)";
  console.log(`  - ${name} -> ${entry.path} ${claudeStatus}`);
}
```

This replaces the existing loop that iterates over `mappings`.

**Step 2: Run full test suite to ensure no regressions**

Run: `node --import tsx --test 'src/**/*.test.ts'`
Expected: PASS (this is a display-only change in the interactive command)

**Step 3: Commit**

```bash
git add src/commands/init.ts
git commit -m "feat: show CLAUDE.md status during init mapping display"
```

---

### Task 7: Create the cross-repo context skill

**Files:**
- Create: `src/skill.ts` (skill content and writer)
- Test: `src/skill.test.ts`
- Modify: `src/commands/init.ts` (call skill writer)
- Modify: `src/commands/scan.ts` (call skill writer after update)

**Step 1: Write the failing tests**

Create `src/skill.test.ts`:

```typescript
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { writeSkill, SKILL_CONTENT } from "./skill.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "skill-test-"));
}

describe("writeSkill", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("creates .claude/skills directory if it does not exist", () => {
    writeSkill(tempDir);

    assert.ok(fs.existsSync(path.join(tempDir, ".claude", "skills")));
  });

  it("writes cross-repo-context.md skill file", () => {
    writeSkill(tempDir);

    const filePath = path.join(tempDir, ".claude", "skills", "cross-repo-context.md");
    assert.ok(fs.existsSync(filePath));
    const content = fs.readFileSync(filePath, "utf-8");
    assert.ok(content.includes("cross-repo-context"));
    assert.ok(content.includes(".repomesh.json"));
    assert.ok(content.includes("CLAUDE.md"));
  });

  it("overwrites existing skill file on re-run", () => {
    const skillDir = path.join(tempDir, ".claude", "skills");
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, "cross-repo-context.md"), "old content", "utf-8");

    writeSkill(tempDir);

    const content = fs.readFileSync(path.join(skillDir, "cross-repo-context.md"), "utf-8");
    assert.ok(!content.includes("old content"));
    assert.ok(content.includes(".repomesh.json"));
  });

  it("returns the file path", () => {
    const result = writeSkill(tempDir);

    assert.equal(result, path.join(tempDir, ".claude", "skills", "cross-repo-context.md"));
  });
});

describe("SKILL_CONTENT", () => {
  it("contains frontmatter with name and description", () => {
    assert.ok(SKILL_CONTENT.includes("name: cross-repo-context"));
    assert.ok(SKILL_CONTENT.includes("description:"));
  });

  it("instructs reading .repomesh.json", () => {
    assert.ok(SKILL_CONTENT.includes(".repomesh.json"));
  });

  it("instructs reading target CLAUDE.md", () => {
    assert.ok(SKILL_CONTENT.includes("CLAUDE.md"));
  });

  it("instructs not modifying target repos", () => {
    assert.ok(SKILL_CONTENT.includes("read-only") || SKILL_CONTENT.includes("do not modify"));
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `node --import tsx --test src/skill.test.ts`
Expected: FAIL — module `./skill.js` not found

**Step 3: Create `src/skill.ts`**

```typescript
import * as fs from "node:fs";
import * as path from "node:path";

export const SKILL_CONTENT = `---
name: cross-repo-context
description: Use when working on code that calls or references an external service — reads cross-repo context from mapped service repos
---

## Cross-Repo Context Navigation

This project uses repo-mesh to track external service dependencies. When you encounter code that interacts with another service (HTTP calls, message queue publishers/consumers, gRPC clients, environment variables referencing other services), follow this process:

### Step 1: Read the service map

Read \`.repomesh.json\` in the project root. It contains a manifest of all known external services with their local paths:

\`\`\`json
{
  "mode": "basic",
  "services": {
    "service-name": {
      "path": "/absolute/path/to/repo",
      "hasClaudeMd": true
    }
  }
}
\`\`\`

### Step 2: Read the target's CLAUDE.md

If \`hasClaudeMd\` is \`true\` for a service, read the CLAUDE.md file at the service's path for high-level context:

- Architecture and conventions
- API contracts and data models
- Important patterns and decisions

### Step 3: Explore target source if needed

If you need deeper detail (specific endpoint request/response shapes, model schemas, error handling, validation logic), explore the target repo's source files using the mapped path.

Look for:
- Route/controller definitions
- Model/schema files
- Middleware and validation
- Shared types and interfaces

### Important

- This is **read-only** with respect to target repos — do not modify files in other repos
- Use findings to inform work in the current repo only
- If a service path no longer exists, flag it to the user (they may need to run \`npx repo-mesh doctor\`)
`;

/**
 * Write the cross-repo-context skill to .claude/skills/.
 * Creates the directory if it doesn't exist. Overwrites on re-run.
 */
export function writeSkill(rootDir: string): string {
  const skillDir = path.join(rootDir, ".claude", "skills");
  fs.mkdirSync(skillDir, { recursive: true });

  const filePath = path.join(skillDir, "cross-repo-context.md");
  fs.writeFileSync(filePath, SKILL_CONTENT, "utf-8");

  return filePath;
}
```

**Step 4: Run tests to verify they pass**

Run: `node --import tsx --test src/skill.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/skill.ts src/skill.test.ts
git commit -m "feat: add cross-repo-context skill writer"
```

---

### Task 8: Integrate skill writer into init and scan commands

**Files:**
- Modify: `src/commands/init.ts` (add writeSkill call)
- Modify: `src/commands/scan.ts` (add writeSkill call after update)

**Step 1: Update init command**

In `src/commands/init.ts`, add import:

```typescript
import { writeSkill } from "../skill.js";
```

After the `.cursorrules` write (around line 159), add:

```typescript
const skillPath = writeSkill(rootDir);
console.log(`Skill installed at ${skillPath}`);
```

**Step 2: Update scan command**

In `src/commands/scan.ts`, add import:

```typescript
import { writeSkill } from "../skill.js";
```

After the `.cursorrules` write in `scanCommand` (around line 191), add:

```typescript
const skillPath = writeSkill(rootDir);
console.log(`Skill updated at ${skillPath}`);
```

**Step 3: Run full test suite**

Run: `node --import tsx --test 'src/**/*.test.ts'`
Expected: PASS

**Step 4: Commit**

```bash
git add src/commands/init.ts src/commands/scan.ts
git commit -m "feat: auto-install cross-repo skill during init and scan"
```

---

### Task 9: Fix all remaining test hardcoded manifests

**Files:**
- Modify: `src/claude-md.test.ts` (add `hasClaudeMd` to all manifest literals)
- Modify: `src/cursorrules.test.ts` (add `hasClaudeMd` to all manifest literals)
- Modify: `src/commands/scan.test.ts` (add `hasClaudeMd` and `claudeMdChanged` to all test data)
- Modify: `src/commands/doctor.test.ts` (add `hasClaudeMd` and `warnings` to all test data)

**Note:** This task may be partially completed during earlier tasks. The purpose is to do a final sweep ensuring ALL test files compile and pass cleanly.

**Step 1: Run full test suite**

Run: `node --import tsx --test 'src/**/*.test.ts'`

Note any remaining failures.

**Step 2: Fix remaining test data**

For each failing test, add `hasClaudeMd: false` to hardcoded service entries, `warnings: []` to hardcoded ServiceCheck objects, and `claudeMdChanged: new Map()` to hardcoded ScanDiff objects.

**Step 3: Run full test suite again**

Run: `node --import tsx --test 'src/**/*.test.ts'`
Expected: ALL PASS

**Step 4: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 5: Commit**

```bash
git add -A
git commit -m "chore: fix all test data for hasClaudeMd and warnings fields"
```
