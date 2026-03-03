# PRD: repo-mesh

## Introduction

repo-mesh is a zero-config CLI tool that gives AI coding agents cross-repository awareness in multi-service architectures. Developers working across multiple repos (microservices, monorepo-adjacent setups) constantly hit a wall: their AI coding agent only sees the current repo and makes assumptions about external services instead of reading the actual implementation. repo-mesh solves this by statically analyzing your codebase to discover every external service dependency, mapping those services to local directories, and generating context files that tell AI agents exactly where to find the real implementation code.

The tool is entirely local — no authentication, no running services, no network calls. It pattern-matches on universal signals (URLs, env vars, proto files, docker-compose, k8s manifests) rather than parsing language-specific ASTs, making it language- and framework-agnostic.

## Goals

- Allow developers to run a single command (`npx repo-mesh init`) to discover all external service dependencies in their codebase
- Map discovered services to local directory paths via interactive prompts
- Generate a `.repomesh.json` manifest that captures service relationships
- Support two analysis modes: basic (service names + paths) and detailed (+ endpoint-level tracking)
- Auto-generate AI tool context files (CLAUDE.md, .cursorrules) so agents know where to look before making assumptions
- Provide a `scan` command to detect changes in service dependencies over time
- Provide a `doctor` command to validate that all mapped paths and endpoints still exist
- Work with any language or framework without requiring language-specific plugins

## User Stories

### US-001: Initialize repo-mesh in a project
**Description:** As a developer, I want to run `npx repo-mesh init` in my project root so that repo-mesh discovers all external service dependencies in my codebase.

**Acceptance Criteria:**
- [ ] Running `npx repo-mesh init` in a project root starts the initialization flow
- [ ] The tool scans the codebase and discovers external service dependencies from: HTTP calls (fetch, axios, etc.), gRPC imports, GraphQL endpoints, message queue publishers/consumers, docker-compose service definitions, environment variables matching patterns like `*_SERVICE_URL` or `*_API_BASE`, OpenAPI spec references, and Kubernetes service manifests
- [ ] Discovered services are deduplicated and presented as a numbered list with the source type (e.g., "user-service (docker-compose)", "payments (env var: PAYMENTS_API_BASE)")
- [ ] If no services are discovered, the tool prints a helpful message and exits cleanly
- [ ] Typecheck passes

### US-002: Choose analysis mode
**Description:** As a developer, I want to choose between basic and detailed analysis modes so that I get the right level of information for my needs.

**Acceptance Criteria:**
- [ ] After discovery, the tool prompts: "Analysis mode: (1) Basic — service names and paths, (2) Detailed — also tracks specific endpoints your code calls"
- [ ] Basic mode records only service name → local path mappings
- [ ] Detailed mode additionally records the list of endpoints called per service (e.g., `GET /api/users/:id`, `POST /api/orders`)
- [ ] The chosen mode is stored in `.repomesh.json` so subsequent `scan` runs use the same mode
- [ ] Typecheck passes

### US-003: Map discovered services to local directories
**Description:** As a developer, I want to map each discovered service to a local directory path so that AI agents can find the implementation code.

**Acceptance Criteria:**
- [ ] For each discovered service, the tool prompts: "Where is [service-name] located locally? (path or 'skip')"
- [ ] Accepts absolute or relative paths
- [ ] Validates that the provided path exists and is a directory
- [ ] If the path doesn't exist, shows an error and re-prompts
- [ ] Allows skipping a service (it won't appear in the manifest)
- [ ] Supports tab-completion for file paths if the terminal supports it
- [ ] Typecheck passes

### US-004: Generate .repomesh.json manifest
**Description:** As a developer, I want a `.repomesh.json` manifest generated after mapping so that the service relationships are persisted.

**Acceptance Criteria:**
- [ ] After mapping, a `.repomesh.json` file is written to the project root
- [ ] In basic mode, the manifest contains: `{ "mode": "basic", "services": { "service-name": { "path": "/absolute/path" } } }`
- [ ] In detailed mode, the manifest additionally contains per-service `endpoints` array (e.g., `["GET /api/users", "POST /api/users"]`) and `sources` array listing files where calls originate (e.g., `["src/api/userClient.ts:14", "src/api/userClient.ts:28"]`)
- [ ] Paths are stored as absolute paths
- [ ] The file is valid JSON and pretty-printed
- [ ] Typecheck passes

### US-005: Generate CLAUDE.md context block
**Description:** As a developer using Claude Code, I want repo-mesh to generate a CLAUDE.md block so that Claude knows where to find external service implementations.

**Acceptance Criteria:**
- [ ] After generating the manifest, the tool creates or appends to `CLAUDE.md` in the project root
- [ ] If `CLAUDE.md` already exists, the tool appends a clearly delimited block (e.g., between `<!-- repo-mesh:start -->` and `<!-- repo-mesh:end -->` markers)
- [ ] If markers already exist, the block is replaced (not duplicated)
- [ ] The block contains structured instructions per service, e.g.: "When you encounter a call to service 'user-service' at endpoint 'GET /api/users/:id', the implementation lives at /Users/me/user-service — read the relevant route handler before making assumptions"
- [ ] In basic mode, instructions reference the service path without specific endpoints
- [ ] In detailed mode, instructions reference specific endpoints
- [ ] Typecheck passes

### US-006: Generate .cursorrules context additions
**Description:** As a developer using Cursor, I want repo-mesh to generate .cursorrules additions so that Cursor's AI knows where to find external service implementations.

**Acceptance Criteria:**
- [ ] After generating the manifest, the tool creates or appends to `.cursorrules` in the project root
- [ ] Uses `# repo-mesh:start` / `# repo-mesh:end` comment markers to delimit the block
- [ ] If markers already exist, the block is replaced (not duplicated)
- [ ] The content follows the same structure as the CLAUDE.md block but formatted for Cursor's rules format
- [ ] Typecheck passes

### US-007: Scan for dependency changes
**Description:** As a developer, I want to run `npx repo-mesh scan` to detect new, removed, or changed service dependencies since the last scan.

**Acceptance Criteria:**
- [ ] Running `npx repo-mesh scan` re-analyzes the codebase using the same mode stored in `.repomesh.json`
- [ ] Prints a diff-style report showing: added services (new dependencies found), removed services (previously tracked but no longer referenced), changed endpoints (detailed mode only — new or removed endpoint calls)
- [ ] If there are changes, prompts the user to confirm before updating the manifest and context files
- [ ] If user confirms, updates `.repomesh.json`, `CLAUDE.md`, and `.cursorrules`
- [ ] If user declines, exits without changes
- [ ] If no changes detected, prints "No changes detected" and exits
- [ ] If `.repomesh.json` doesn't exist, prints an error suggesting `npx repo-mesh init`
- [ ] Typecheck passes

### US-008: Validate with doctor command
**Description:** As a developer, I want to run `npx repo-mesh doctor` to verify that all mapped paths still exist and endpoints are valid.

**Acceptance Criteria:**
- [ ] Running `npx repo-mesh doctor` reads `.repomesh.json` and validates each entry
- [ ] Checks that every mapped local path exists and is a directory
- [ ] In detailed mode, checks that the endpoints your code calls actually have corresponding route definitions in the target repos (best-effort pattern matching on route files)
- [ ] Prints a health report with pass/fail per service, e.g.: `user-service: OK`, `payments: FAIL — path /Users/me/old-payments does not exist`
- [ ] Exits with code 0 if all checks pass, code 1 if any fail
- [ ] If `.repomesh.json` doesn't exist, prints an error suggesting `npx repo-mesh init`
- [ ] Typecheck passes

### US-009: Static analysis — HTTP call detection
**Description:** As a developer, I want repo-mesh to detect HTTP calls to external services in my source code regardless of language or HTTP library.

**Acceptance Criteria:**
- [ ] Detects `fetch()`, `axios`, `got`, `superagent`, `http.get/post/put/delete`, `requests.get/post` (Python), and similar common HTTP client patterns
- [ ] Extracts the base URL or path pattern from string literals and template literals
- [ ] Detects URL construction from environment variables (e.g., `process.env.USER_SERVICE_URL + '/api/users'`)
- [ ] Does not flag internal/relative URLs (e.g., `/api/local-endpoint`)
- [ ] Typecheck passes

### US-010: Static analysis — environment variable detection
**Description:** As a developer, I want repo-mesh to detect environment variables that follow common service URL naming patterns.

**Acceptance Criteria:**
- [ ] Scans `.env`, `.env.example`, `.env.local`, `docker-compose.yml`, and source files for env var references
- [ ] Detects patterns: `*_SERVICE_URL`, `*_API_BASE`, `*_API_URL`, `*_BASE_URL`, `*_ENDPOINT`, `*_HOST`
- [ ] Extracts the service name from the variable name (e.g., `USER_SERVICE_URL` → "user")
- [ ] Typecheck passes

### US-011: Static analysis — docker-compose detection
**Description:** As a developer, I want repo-mesh to detect service dependencies defined in docker-compose files.

**Acceptance Criteria:**
- [ ] Parses `docker-compose.yml` and `docker-compose.yaml` files
- [ ] Extracts service names from the `services:` block
- [ ] Detects `depends_on` relationships to identify which services the current project calls
- [ ] Typecheck passes

### US-012: Static analysis — gRPC and protobuf detection
**Description:** As a developer, I want repo-mesh to detect gRPC service dependencies from proto file imports.

**Acceptance Criteria:**
- [ ] Scans for `.proto` files and `import` statements within them
- [ ] Detects gRPC client instantiations in source code (e.g., `new UserServiceClient()`)
- [ ] Extracts service names from proto package names or service definitions
- [ ] Typecheck passes

### US-013: Static analysis — Kubernetes manifest detection
**Description:** As a developer, I want repo-mesh to detect service dependencies from Kubernetes manifests.

**Acceptance Criteria:**
- [ ] Scans for `k8s/`, `kubernetes/`, `deploy/` directories and YAML files with `kind: Service` or `kind: Deployment`
- [ ] Extracts service names from `metadata.name` fields
- [ ] Detects service references in environment variable definitions within pod specs
- [ ] Typecheck passes

### US-014: Static analysis — GraphQL and OpenAPI detection
**Description:** As a developer, I want repo-mesh to detect GraphQL endpoint usage and OpenAPI spec references.

**Acceptance Criteria:**
- [ ] Detects GraphQL client usage (Apollo, urql, graphql-request) and extracts endpoint URLs
- [ ] Scans for OpenAPI/Swagger spec files (`openapi.yml`, `swagger.json`, etc.) and extracts referenced service URLs
- [ ] Detects `$ref` references to external specs
- [ ] Typecheck passes

### US-015: Static analysis — message queue detection
**Description:** As a developer, I want repo-mesh to detect message queue publishers and consumers.

**Acceptance Criteria:**
- [ ] Detects common MQ patterns: RabbitMQ (amqplib), Kafka (kafkajs), Redis pub/sub, AWS SQS/SNS, NATS
- [ ] Extracts queue/topic names as service identifiers
- [ ] Identifies whether the current code is a publisher or consumer for each queue/topic
- [ ] Typecheck passes

### US-016: CLI help and version
**Description:** As a developer, I want `npx repo-mesh --help` and `npx repo-mesh --version` to work as expected.

**Acceptance Criteria:**
- [ ] `--help` prints usage info listing all commands (`init`, `scan`, `doctor`) with short descriptions
- [ ] `--version` prints the current version from package.json
- [ ] Running with no arguments prints help
- [ ] Typecheck passes

## Functional Requirements

- FR-1: The CLI must be executable via `npx repo-mesh <command>` without any prior installation or configuration
- FR-2: The `init` command must scan the current directory recursively, respecting `.gitignore` patterns, to discover external service dependencies
- FR-3: The `init` command must support two analysis modes: basic (service name + local path) and detailed (+ endpoints + source locations)
- FR-4: The `init` command must present discovered services interactively and prompt the user to map each to a local directory path
- FR-5: The tool must generate a `.repomesh.json` manifest in the project root containing all service mappings
- FR-6: The tool must generate a `CLAUDE.md` context block with repo-mesh markers that can be updated without duplicating
- FR-7: The tool must generate a `.cursorrules` context block with repo-mesh markers that can be updated without duplicating
- FR-8: The `scan` command must compare current analysis results against the existing manifest and present a diff-style report
- FR-9: The `scan` command must prompt for confirmation before applying changes to the manifest and context files
- FR-10: The `doctor` command must validate that all mapped paths exist and, in detailed mode, that referenced endpoints exist in target repos
- FR-11: The `doctor` command must exit with code 0 on success and code 1 on any validation failure
- FR-12: Static analysis must detect dependencies from: HTTP clients, environment variables, docker-compose, gRPC/protobuf, Kubernetes manifests, GraphQL clients, OpenAPI specs, and message queue libraries
- FR-13: The tool must never make network calls — all analysis is local and file-based
- FR-14: The tool must respect `.gitignore` and skip `node_modules`, `.git`, and other common non-source directories during scanning

## Non-Goals

- No language-specific AST parsing — the tool uses regex/pattern matching on universal signals only
- No remote service discovery or network probing
- No authentication or account system
- No centralized registry or cloud sync of manifests
- No automatic code modification or refactoring
- No runtime monitoring or tracing of service calls
- No GitHub Copilot instructions file (`.github/copilot-instructions.md`) in v1 — nice-to-have for later
- No automatic path detection or guessing — users explicitly map each service
- No watch mode or file system monitoring for continuous scanning
- No monorepo-specific tooling (Nx, Turborepo integration) — works at the individual repo level

## Technical Considerations

- **Runtime:** Node.js (TypeScript), published to npm as `repo-mesh`
- **CLI framework:** Consider `commander` or `yargs` for command parsing
- **Interactive prompts:** Use `@inquirer/prompts` for terminal interactions
- **File scanning:** Use `fast-glob` or `globby` for recursive file discovery, respecting `.gitignore`
- **YAML parsing:** Use `yaml` package for docker-compose and k8s manifests
- **No runtime dependencies on scanned projects:** The tool reads files as plain text and applies regex patterns — it does not import or execute any code from the target project
- **Performance:** Scanning should complete in under 10 seconds for repos with up to 10,000 files
- **Binary size:** Keep dependencies minimal since this runs via `npx` and is downloaded on first use

## Success Metrics

- Developer can go from zero to a working `.repomesh.json` + AI context files in under 2 minutes
- AI agents (Claude Code, Cursor) follow the generated instructions and read external service code before making assumptions
- `scan` correctly detects added/removed service dependencies when code changes
- `doctor` catches stale paths within 1 second
- The tool works out of the box on projects using Node.js, Python, Go, Java, and Ruby without any configuration

## Open Questions

- Should `.repomesh.json` store relative paths (relative to project root) or absolute paths? Absolute is simpler but breaks when moving directories. Relative requires a known root.
- Should the tool detect and warn about circular service dependencies (A calls B, B calls A)?
- Should there be a `repo-mesh generate` command that regenerates context files from an existing manifest without re-scanning?
- How should the tool handle monorepos where multiple services live in subdirectories of the same repo?
- Should the tool support a `--ci` flag for non-interactive usage (e.g., in CI pipelines for validation only)?
