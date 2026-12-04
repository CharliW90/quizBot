import { Collection, Interaction, MessageFlags } from "discord.js";
import { logger } from "../utils/logger.js";
import type { Command } from "./types.js";

const tags = { component: "handler" };

export function createInteractionHandler(commands: Collection<string, Command>) {
  return async (interaction: Interaction) => {
    if (interaction.isAutocomplete()) {
      const command = commands.get(interaction.commandName);
      if (!command?.autocomplete) return;

      try {
        await command.autocomplete(interaction);
      } catch (error) {
        logger.error({ ...tags, error, command: interaction.commandName }, "Autocomplete failed");
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const displayName = interaction.user?.globalName ?? interaction.user?.username ?? "unknown";

    logger.info(
      { ...tags, command: interaction.commandName, user: displayName, guild: interaction.guildId },
      `${displayName} invoked /${interaction.commandName}`,
    );

    const command = commands.get(interaction.commandName);

    if (!command) {
      await interaction.reply({
        content: `Command \`${interaction.commandName}\` not found.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    try {
      await command.execute(interaction);
    } catch (error) {
      logger.error({ ...tags, error, command: interaction.commandName }, "Command execution failed");

      const content = "An unexpected error occurred. Please try again later.";

      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content });
        } else {
          await interaction.reply({ content, flags: MessageFlags.Ephemeral });
        }
      } catch (replyError) {
        logger.error({ ...tags, error: replyError, command: interaction.commandName }, "Failed to send error response");
      }
    }
  };
}
