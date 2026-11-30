import { REST, Routes } from "discord.js";
import { join } from "node:path";
import { createBot, loadCommands, createInteractionHandler } from "./bot/index.js";
import { loadConfig } from "./utils/config.js";
import { logger } from "./utils/logger.js";

const tags = { component: "startup" };

async function main() {
  logger.info(tags, "Starting QuizBot...");

  logger.info(tags, "Loading config...");
  const config = loadConfig();
  logger.info({ ...tags, projectId: config.FIREBASE_PROJECT_ID }, "Config loaded");

  const { client, login } = createBot();

  logger.info(tags, "Loading commands...");
  const commands = await loadCommands(join(import.meta.dirname, "commands"));
  logger.info({ ...tags, count: commands.size }, `Loaded ${commands.size} command(s)`);

  const handler = createInteractionHandler(commands);
  client.on("interactionCreate", handler);

  logger.info(tags, "Registering commands with Discord...");
  const commandData = commands.map((cmd) => cmd.data.toJSON());
  const rest = new REST({ version: "10" }).setToken(config.DISCORD_TOKEN);
  await rest.put(Routes.applicationCommands(config.DISCORD_CLIENT_ID), {
    body: commandData,
  });
  if (process.env.GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(config.DISCORD_CLIENT_ID, process.env.GUILD_ID), { body: [] });
    logger.warn(tags, "Reset commands for single guild ID, per env.GUILD_ID on the container");
  }
  logger.info({ ...tags, count: commandData.length }, `Registered ${commandData.length} command(s) with Discord`);

  logger.info(tags, "Connecting to Discord gateway...");
  await login();
}

main().catch((error) => {
  logger.error({ ...tags, error }, "Fatal startup error");
  process.exit(1);
});
