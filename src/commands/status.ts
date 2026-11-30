import {
  ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { Command } from "../bot/types.js";
import { getDb } from "../integrations/firestore/client.js";
import { getFormIds } from "../integrations/firestore/guild-config.js";
import { createFormsClient } from "../integrations/forms/client.js";
import { checkStatus, type StatusResult } from "../services/check-status.js";
import { EmbedBuilder } from "discord.js";
import { EMBED_AUTHOR } from "../utils/embeds.js";
import { logger } from "../utils/logger.js";

const tags = { command: "status" };
const REQUIRED_PERMISSIONS = ["ManageChannels", "ManageRoles"];

function statusLine(label: string, healthy: boolean, detail: string): string {
  const icon = healthy ? "✅" : "❌";
  return `${icon}  **${label}** - ${detail}`;
}

function formatResult(result: StatusResult): EmbedBuilder {
  const formsHealthy = result.configuredForms.length === 0 || result.configuredForms.every((f) => f.accessible);
  const allHealthy =
    result.firestore.healthy && result.formsApi.healthy && result.permissions.healthy && formsHealthy;

  const lines: string[] = [];

  lines.push(
    statusLine(
      "Firestore",
      result.firestore.healthy,
      result.firestore.healthy ? "Connected" : result.firestore.reason,
    ),
  );

  lines.push(
    statusLine(
      "Google Forms",
      result.formsApi.healthy,
      result.formsApi.healthy ? "Authenticated" : result.formsApi.reason,
    ),
  );

  if (result.permissions.healthy) {
    lines.push(statusLine("Permissions", true, "All granted"));
  } else {
    lines.push(
      statusLine("Permissions", false, `Missing: ${result.permissions.missing.join(", ")}`),
    );
  }

  if (result.configuredForms.length > 0) {
    const formLines = result.configuredForms.map((f) => {
      const icon = f.accessible ? "✅" : "❌";
      const detail = f.accessible ? `\`${f.formId.slice(0, 8)}...\`` : f.reason ?? "Not found";
      return `${icon}  Round ${f.round} - ${detail}`;
    });
    const allAccessible = result.configuredForms.every((f) => f.accessible);
    lines.push(statusLine("Configured Forms", allAccessible, `${result.configuredForms.length} round(s)`));
    lines.push(...formLines.map((l) => `  ${l}`));
  } else {
    lines.push(statusLine("Configured Forms", true, "No forms configured"));
  }

  lines.push(statusLine("Uptime", true, result.uptime));

  return new EmbedBuilder()
    .setAuthor(EMBED_AUTHOR)
    .setTitle("Bot Status")
    .setDescription(lines.join("\n"))
    .setColor(allHealthy ? 0x2ecc71 : 0xe74c3c);
}

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("status")
    .setDescription("Show integration health and bot status")
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels) as SlashCommandBuilder,

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guild = interaction.guild!;
    const me = guild.members.me!;
    const botPermissions = me.permissions.toArray().map(String);

    const db = getDb();
    const formsClient = createFormsClient();

    const formIdsResult = await getFormIds(db, guild.id);
    const formIds = formIdsResult.ok ? formIdsResult.data : {};

    const result = await checkStatus({
      pingFirestore: async () => {
        logger.info({ ...tags, integration: "firestore" }, "Pinging Firestore");
        await db.listCollections();
      },
      pingFormsApi: async () => {
        try {
          await formsClient.getForm("__ping__");
        } catch (e: unknown) {
          const code = (e as { code?: number }).code;
          if (code === 404) return;
          throw e;
        }
      },
      botPermissions,
      requiredPermissions: REQUIRED_PERMISSIONS,
      uptimeMs: interaction.client.uptime,
      formIds,
      checkFormAccess: async (formId: string) => {
        await formsClient.getForm(formId);
      },
    });

    logger.info(
      { ...tags, firestore: result.firestore.healthy, forms: result.formsApi.healthy, permissions: result.permissions.healthy },
      `Health check - Firestore: ${result.firestore.healthy ? "ok" : "down"}, Forms: ${result.formsApi.healthy ? "ok" : "down"}, Permissions: ${result.permissions.healthy ? "ok" : "missing"}`,
    );

    await interaction.editReply({ embeds: [formatResult(result)] });
  },
};

export default command;
