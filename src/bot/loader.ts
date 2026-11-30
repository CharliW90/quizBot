import { Collection } from "discord.js";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { logger } from "../utils/logger.js";
import type { Command } from "./types.js";

function isValidCommand(value: unknown): value is Command {
  return (
    typeof value === "object" &&
    value !== null &&
    "data" in value &&
    "execute" in value &&
    typeof (value as Command).data.name === "string" &&
    typeof (value as Command).execute === "function"
  );
}

const tags = { component: "loader" };

export async function loadCommands(commandsDir: string): Promise<Collection<string, Command>> {
  const commands = new Collection<string, Command>();

  const entries = readdirSync(commandsDir, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".js")) continue;
    if (entry.name.endsWith(".d.ts")) continue;
    if (entry.name.includes(".test.")) continue;

    const filePath = join(commandsDir, entry.name);
    const mod = await import(filePath);
    const command = mod.default;

    if (!isValidCommand(command)) {
      logger.warn({ ...tags, file: entry.name }, `Skipping ${entry.name}: no valid command export`);
      continue;
    }

    commands.set(command.data.name, command);
    logger.info({ ...tags, command: command.data.name }, `Loaded command: ${command.data.name}`);
  }

  return commands;
}
