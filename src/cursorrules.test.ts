import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { generateCursorrulesBlock, writeCursorrules } from "./cursorrules.js";
import type { Manifest } from "./manifest.js";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cursorrules-test-"));
}

describe("generateCursorrulesBlock", () => {
  it("generates block with start/end markers", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth-service", hasClaudeMd: false },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(block.startsWith("# repo-mesh:start"));
    assert.ok(block.endsWith("# repo-mesh:end"));
  });

  it("includes service name and path in basic mode", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth-service", hasClaudeMd: false },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(block.includes("auth"));
    assert.ok(block.includes("/repos/auth-service"));
  });

  it("includes multiple services in basic mode", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth-service", hasClaudeMd: false },
        payments: { path: "/repos/payments", hasClaudeMd: false },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(block.includes("auth"));
    assert.ok(block.includes("/repos/auth-service"));
    assert.ok(block.includes("payments"));
    assert.ok(block.includes("/repos/payments"));
  });

  it("does not include endpoints in basic mode", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth-service", hasClaudeMd: false },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(!block.includes("Endpoints"));
  });

  it("includes endpoints in detailed mode", () => {
    const manifest: Manifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user-service",
          hasClaudeMd: false,
          endpoints: ["https://user-api.example.com/users", "USER_SERVICE_URL"],
          sources: ["/app/client.ts"],
        },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(block.includes("https://user-api.example.com/users"));
    assert.ok(block.includes("USER_SERVICE_URL"));
  });

  it("includes source files in detailed mode", () => {
    const manifest: Manifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user-service",
          hasClaudeMd: false,
          endpoints: ["https://user-api.example.com/users"],
          sources: ["/app/client.ts", "/app/api.ts"],
        },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(block.includes("/app/client.ts"));
    assert.ok(block.includes("/app/api.ts"));
  });

  it("returns empty-ish block when no services", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {},
    };

    const block = generateCursorrulesBlock(manifest);

    assert.ok(block.startsWith("# repo-mesh:start"));
    assert.ok(block.endsWith("# repo-mesh:end"));
  });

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

  it("uses # comment syntax instead of HTML comments", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
      },
    };

    const block = generateCursorrulesBlock(manifest);

    // Should NOT contain HTML comment markers
    assert.ok(!block.includes("<!--"));
    assert.ok(!block.includes("-->"));
    // Should use # style markers
    assert.ok(block.includes("# repo-mesh:start"));
    assert.ok(block.includes("# repo-mesh:end"));
  });
});

describe("writeCursorrules", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("creates .cursorrules if it does not exist", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
      },
    };

    writeCursorrules(tempDir, manifest);

    const filePath = path.join(tempDir, ".cursorrules");
    assert.ok(fs.existsSync(filePath));
    const content = fs.readFileSync(filePath, "utf-8");
    assert.ok(content.includes("# repo-mesh:start"));
    assert.ok(content.includes("# repo-mesh:end"));
    assert.ok(content.includes("auth"));
  });

  it("appends block to existing .cursorrules without markers", () => {
    const existingContent = "# My Project Rules\n\nSome existing rules.\n";
    fs.writeFileSync(path.join(tempDir, ".cursorrules"), existingContent, "utf-8");

    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
      },
    };

    writeCursorrules(tempDir, manifest);

    const content = fs.readFileSync(path.join(tempDir, ".cursorrules"), "utf-8");
    // Original content preserved
    assert.ok(content.includes("# My Project Rules"));
    assert.ok(content.includes("Some existing rules."));
    // Block appended
    assert.ok(content.includes("# repo-mesh:start"));
    assert.ok(content.includes("# repo-mesh:end"));
    assert.ok(content.includes("auth"));
  });

  it("replaces existing block when markers already exist", () => {
    const existingContent =
      "# My Rules\n\n# repo-mesh:start\nold content\n# repo-mesh:end\n\nOther rules.\n";
    fs.writeFileSync(path.join(tempDir, ".cursorrules"), existingContent, "utf-8");

    const manifest: Manifest = {
      mode: "basic",
      services: {
        payments: { path: "/repos/payments", hasClaudeMd: false },
      },
    };

    writeCursorrules(tempDir, manifest);

    const content = fs.readFileSync(path.join(tempDir, ".cursorrules"), "utf-8");
    // Original surrounding content preserved
    assert.ok(content.includes("# My Rules"));
    assert.ok(content.includes("Other rules."));
    // Old content replaced
    assert.ok(!content.includes("old content"));
    // New content present
    assert.ok(content.includes("payments"));
    assert.ok(content.includes("/repos/payments"));
  });

  it("does not duplicate markers on repeated writes", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
      },
    };

    writeCursorrules(tempDir, manifest);
    writeCursorrules(tempDir, manifest);

    const content = fs.readFileSync(path.join(tempDir, ".cursorrules"), "utf-8");
    const startCount = content.split("# repo-mesh:start").length - 1;
    const endCount = content.split("# repo-mesh:end").length - 1;
    assert.equal(startCount, 1);
    assert.equal(endCount, 1);
  });

  it("returns the file path", () => {
    const manifest: Manifest = {
      mode: "basic",
      services: {},
    };

    const result = writeCursorrules(tempDir, manifest);

    assert.equal(result, path.join(tempDir, ".cursorrules"));
  });

  it("handles detailed mode content in write", () => {
    const manifest: Manifest = {
      mode: "detailed",
      services: {
        user: {
          path: "/repos/user-service",
          hasClaudeMd: false,
          endpoints: ["https://user.example.com/api"],
          sources: ["/app/client.ts"],
        },
      },
    };

    writeCursorrules(tempDir, manifest);

    const content = fs.readFileSync(path.join(tempDir, ".cursorrules"), "utf-8");
    assert.ok(content.includes("https://user.example.com/api"));
    assert.ok(content.includes("/app/client.ts"));
  });

  it("preserves content before and after markers on replace", () => {
    const existingContent =
      "# Header\n\nBefore content.\n\n# repo-mesh:start\nold\n# repo-mesh:end\n\nAfter content.\n";
    fs.writeFileSync(path.join(tempDir, ".cursorrules"), existingContent, "utf-8");

    const manifest: Manifest = {
      mode: "basic",
      services: {
        auth: { path: "/repos/auth", hasClaudeMd: false },
      },
    };

    writeCursorrules(tempDir, manifest);

    const content = fs.readFileSync(path.join(tempDir, ".cursorrules"), "utf-8");
    assert.ok(content.includes("Before content."));
    assert.ok(content.includes("After content."));
    assert.ok(content.includes("auth"));
    assert.ok(!content.includes("\nold\n"));
  });
});
