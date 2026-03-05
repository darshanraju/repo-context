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
