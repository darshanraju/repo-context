# Design: CLAUDE.md Target Check + Cross-Repo Context Skill

## Problem

repo-mesh links to target repos by path but doesn't check whether those repos have a CLAUDE.md file. AI agents have no signal about whether cross-repo context is available, and no guidance on how to use it.

## Solution

Two additions:

1. **CLAUDE.md presence detection** — check if each mapped service's repo contains a CLAUDE.md, persist the result, surface it across all three commands, and include the path in generated output files.
2. **Cross-repo context skill** — auto-install a Claude Code skill that teaches the AI agent how to navigate to and use context from linked repos.

## Data Model

Add `hasClaudeMd: boolean` to both service entry types in `manifest.ts`:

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

Checked via `fs.existsSync(path.join(servicePath, 'CLAUDE.md'))` during `buildManifest`.

## Command Changes

### init

After mapping, show CLAUDE.md status per service:

```
  - auth -> /repos/auth-service (has CLAUDE.md)
  - payments -> /repos/payments (no CLAUDE.md)
```

At the end of init, also write the cross-repo context skill to `.claude/skills/cross-repo-context.md`.

### scan

Detect CLAUDE.md status changes in the diff:

```
  ~ auth: CLAUDE.md added
  ~ payments: CLAUDE.md removed
```

### doctor

Check CLAUDE.md presence as a **warning** (not a hard failure):

```
  auth: OK
  payments: WARN — no CLAUDE.md found at /repos/payments/CLAUDE.md
```

Doctor exits 0 if only CLAUDE.md warnings exist — they don't fail the health check.

## Output Generation

### claude-md.ts / cursorrules.ts

When `hasClaudeMd` is true, add a context file line:

**Basic mode:**
```markdown
### auth
- **Path:** `/repos/auth-service`
- **Context file:** `/repos/auth-service/CLAUDE.md`
```

**Detailed mode:**
```markdown
### auth
- **Path:** `/repos/auth-service`
- **Context file:** `/repos/auth-service/CLAUDE.md`
- **Endpoints:**
  - `https://auth.example.com/login`
- **Referenced from:**
  - `/src/api/auth-client.ts`
```

When `hasClaudeMd` is false, no context file line.

## Cross-Repo Context Skill

Written to `.claude/skills/cross-repo-context.md` during `init`. Overwritten on each run (no marker-based merge).

**Trigger:** When working on code that calls or references an external service.

**Behavior:**
1. Read `.repomesh.json` to find the service name and path
2. If `hasClaudeMd: true`, read the target's CLAUDE.md first for high-level context
3. If more detail is needed, explore the target repo's source files using the mapped path
4. Use findings to inform work in the current repo — don't modify the target repo

**Scope:** Read-only with respect to target repos. Also updated by `scan` if the manifest changes.
