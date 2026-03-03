#!/usr/bin/env node

import { createRequire } from "node:module";
import { Command } from "commander";
import { initCommand } from "./commands/init.js";
import { scanCommand } from "./commands/scan.js";
import { doctorCommand } from "./commands/doctor.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

const program = new Command();

program
  .name("repo-mesh")
  .description(
    "Zero-config CLI tool that gives AI coding agents cross-repository awareness in multi-service architectures"
  )
  .version(pkg.version);

program
  .command("init")
  .description(
    "Scan the current project for service dependencies and generate context files"
  )
  .action(initCommand);

program
  .command("scan")
  .description(
    "Re-scan for changes in service dependencies since the last init"
  )
  .action(scanCommand);

program
  .command("doctor")
  .description(
    "Validate that all mapped service paths and endpoints are still valid"
  )
  .action(doctorCommand);

if (!process.argv.slice(2).length) {
  program.outputHelp();
  process.exit(0);
}

program.parse();
