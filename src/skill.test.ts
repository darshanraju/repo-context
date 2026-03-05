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
