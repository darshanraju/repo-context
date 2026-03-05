import * as fs from "node:fs";
import * as path from "node:path";
import type { Manifest, DetailedServiceEntry } from "./manifest.js";

const START_MARKER = "<!-- repo-mesh:start -->";
const END_MARKER = "<!-- repo-mesh:end -->";

/**
 * Generate the CLAUDE.md content block for the given manifest.
 * The block is delimited by repo-mesh markers.
 */
export function generateClaudeBlock(manifest: Manifest): string {
  const lines: string[] = [];
  lines.push(START_MARKER);
  lines.push("");
  lines.push("## Cross-Repository Service Map");
  lines.push("");

  const serviceNames = Object.keys(manifest.services);

  if (serviceNames.length > 0) {
    lines.push(
      "This project communicates with the following services. When working on code that interacts with these services, refer to their implementations for context."
    );
    lines.push("");

    for (const name of serviceNames) {
      const entry = manifest.services[name];
      lines.push(`### ${name}`);
      lines.push("");
      lines.push(`- **Path:** \`${entry.path}\``);

      if (entry.hasClaudeMd) {
        lines.push(`- **Context file:** \`${entry.path}/CLAUDE.md\``);
      }

      if (manifest.mode === "detailed") {
        const detailed = entry as DetailedServiceEntry;

        if (detailed.endpoints.length > 0) {
          lines.push(`- **Endpoints:**`);
          for (const endpoint of detailed.endpoints) {
            lines.push(`  - \`${endpoint}\``);
          }
        }

        if (detailed.sources.length > 0) {
          lines.push(`- **Referenced from:**`);
          for (const source of detailed.sources) {
            lines.push(`  - \`${source}\``);
          }
        }
      }

      lines.push("");
    }
  }

  lines.push(END_MARKER);

  return lines.join("\n");
}

/**
 * Write or update the CLAUDE.md file in the given root directory.
 * If CLAUDE.md exists and contains markers, replaces the block.
 * If CLAUDE.md exists without markers, appends the block.
 * If CLAUDE.md doesn't exist, creates it.
 */
export function writeClaudeMd(rootDir: string, manifest: Manifest): string {
  const filePath = path.join(rootDir, "CLAUDE.md");
  const block = generateClaudeBlock(manifest);

  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, "utf-8");

    const startIdx = existing.indexOf(START_MARKER);
    const endIdx = existing.indexOf(END_MARKER);

    if (startIdx !== -1 && endIdx !== -1) {
      // Replace existing block
      const before = existing.substring(0, startIdx);
      const after = existing.substring(endIdx + END_MARKER.length);
      fs.writeFileSync(filePath, before + block + after, "utf-8");
    } else {
      // Append block
      const separator = existing.endsWith("\n") ? "\n" : "\n\n";
      fs.writeFileSync(filePath, existing + separator + block + "\n", "utf-8");
    }
  } else {
    // Create new file
    fs.writeFileSync(filePath, block + "\n", "utf-8");
  }

  return filePath;
}
