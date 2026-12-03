import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { Command } from "../bot/types.js";
import { getDb } from "../integrations/firestore/client.js";
import { getAdminChannel, getFormIds, setAdminChannel, setFormId } from "../integrations/firestore/guild-config.js";
import { errorEmbed, successEmbed } from "../utils/embeds.js";
import { notifyAdminChannel } from "../utils/notify-admin.js";
import { logger } from "../utils/logger.js";

const tags = { command: "setup" };
const CONFIRMATION_TIMEOUT_MS = 60_000;

async function resolveChannelLabel(guild: ChatInputCommandInteraction["guild"], channelId: string): Promise<string> {
  if (!guild) return "DELETED";
  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel) return "DELETED";
    return `<#${channel.id}>`;
  } catch {
    return "DELETED";
  }
}

async function handleForm(interaction: ChatInputCommandInteraction) {
  const guild = interaction.guild!;
  const db = getDb();

  const adminResult = await getAdminChannel(db, guild.id);
  const hasAdminChannel = adminResult.ok && adminResult.data !== null;

  if (!hasAdminChannel) {
    const channelName = interaction.channel && "name" in interaction.channel ? `#${interaction.channel.name}` : "this channel";

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("confirm").setLabel("Set Admin Channel & Continue").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
    );

    const confirmation = await interaction.reply({
      content: `No admin notifications channel configured.\n\n${channelName} will be set as the admin channel. All admin command notifications will be posted here.`,
      components: [row],
      flags: MessageFlags.Ephemeral,
    });

    try {
      const reply = await confirmation.awaitMessageComponent({
        filter: (i) => i.user.id === interaction.user.id,
        time: CONFIRMATION_TIMEOUT_MS,
      });
      await reply.deferUpdate();

      if (reply.customId === "cancel") {
        await interaction.editReply({ content: "Cancelled.", components: [] });
        return;
      }
    } catch {
      await interaction.editReply({ content: "Timed out.", components: [] });
      return;
    }

    await setAdminChannel(db, guild.id, interaction.channelId);
    logger.info({ ...tags, guildId: guild.id, channelId: interaction.channelId }, "Admin channel set during form setup");

    await interaction.editReply({ content: "Admin channel set. Configuring form...", components: [] });
  } else {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const roundNumber = interaction.options.getInteger("round", true);
  const formInput = interaction.options.getString("form_id", true);

  logger.info({ ...tags, roundNumber, formId: formInput, guild: guild.id }, `Configuring round ${roundNumber}`);

  const result = await setFormId(db, guild.id, roundNumber, formInput);

  if (!result.ok) {
    logger.warn({ ...tags, error: result.error, roundNumber, formId: formInput }, "Failed to set form ID");
    await interaction.editReply({ embeds: [errorEmbed("Setup Error", result.error)] });
    return;
  }

  const { overwritten, previousFormId } = result.data;
  const description = overwritten
    ? `Round ${roundNumber} form ID overwritten (was: \`${previousFormId}\`)`
    : `Round ${roundNumber} configured successfully`;

  logger.info({ ...tags, roundNumber, overwritten }, `Round ${roundNumber} configured${overwritten ? " (overwritten)" : ""}`);

  await interaction.editReply({ embeds: [successEmbed("Quiz Setup", description)] });
  await notifyAdminChannel(db, guild, successEmbed("Quiz Setup", description));
}

async function handleAdminChannel(interaction: ChatInputCommandInteraction) {
  const guild = interaction.guild!;
  const db = getDb();
  const newChannelId = interaction.channelId;

  const adminResult = await getAdminChannel(db, guild.id);
  const currentChannelId = adminResult.ok ? adminResult.data : null;

  if (currentChannelId === newChannelId) {
    await interaction.reply({
      embeds: [successEmbed("Already Set", "This channel is already the admin notifications channel.")],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  let prompt: string;
  if (!currentChannelId) {
    const channelName = interaction.channel && "name" in interaction.channel ? `#${interaction.channel.name}` : "this channel";
    prompt = `Set ${channelName} as the admin notifications channel?`;
  } else {
    const oldLabel = await resolveChannelLabel(guild, currentChannelId);
    const channelName = interaction.channel && "name" in interaction.channel ? `#${interaction.channel.name}` : "this channel";
    prompt = `Change admin notifications channel from ${oldLabel} to ${channelName}?`;
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("confirm").setLabel("Confirm").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
  );

  const confirmation = await interaction.reply({
    content: prompt,
    components: [row],
    flags: MessageFlags.Ephemeral,
  });

  try {
    const reply = await confirmation.awaitMessageComponent({
      filter: (i) => i.user.id === interaction.user.id,
      time: CONFIRMATION_TIMEOUT_MS,
    });
    await reply.deferUpdate();

    if (reply.customId === "cancel") {
      await interaction.editReply({ content: "Cancelled.", components: [] });
      return;
    }
  } catch {
    await interaction.editReply({ content: "Timed out.", components: [] });
    return;
  }

  await setAdminChannel(db, guild.id, newChannelId);
  logger.info({ ...tags, guildId: guild.id, channelId: newChannelId }, "Admin channel updated");

  await interaction.editReply({
    embeds: [successEmbed("Admin Channel Set", `Admin notifications will now be posted in <#${newChannelId}>.`)],
    components: [],
  });

  if (currentChannelId && currentChannelId !== newChannelId) {
    const oldLabel = await resolveChannelLabel(guild, currentChannelId);
    if (oldLabel !== "DELETED") {
      try {
        const oldChannel = await guild.channels.fetch(currentChannelId);
        if (oldChannel && "send" in oldChannel) {
          await oldChannel.send({
            embeds: [successEmbed("Admin Channel Moved", `Admin notifications have been moved to <#${newChannelId}>.`)],
          });
        }
      } catch {
        // Old channel gone - nothing to notify
      }
    }
  }

  await notifyAdminChannel(db, guild, successEmbed("Admin Channel Set", `This channel is now the admin notifications channel.`));
}

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Configure quiz bot settings")
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub
        .setName("form")
        .setDescription("Configure a Google Form ID for a quiz round")
        .addIntegerOption((opt) =>
          opt
            .setName("round")
            .setDescription("Round number")
            .setRequired(true)
            .setMinValue(1)
            .setAutocomplete(true),
        )
        .addStringOption((opt) =>
          opt.setName("form_id").setDescription("Google Form ID or full URL").setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("admin-channel")
        .setDescription("Set this channel as the admin notifications channel"),
    ) as unknown as SlashCommandBuilder,

  async autocomplete(interaction) {
    const subcommand = interaction.options.getSubcommand();
    if (subcommand !== "form") {
      await interaction.respond([]);
      return;
    }

    const focused = interaction.options.getFocused();
    const db = getDb();
    const result = await getFormIds(db, interaction.guildId!);

    if (!result.ok) {
      await interaction.respond([]);
      return;
    }

    const existing = result.data;
    const keys = Object.keys(existing)
      .map(Number)
      .sort((a, b) => a - b);
    const nextRound = keys.length > 0 ? Math.max(...keys) + 1 : 1;

    const choices = [
      ...keys.map((n) => ({ name: `Round ${n} (overwrite)`, value: n })),
      { name: `Round ${nextRound} (next)`, value: nextRound },
    ];

    const filtered = focused ? choices.filter((c) => String(c.value).startsWith(focused)) : choices;

    await interaction.respond(filtered.slice(0, 25));
  },

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
      await interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "form") {
      await handleForm(interaction);
    } else if (subcommand === "admin-channel") {
      await handleAdminChannel(interaction);
    }
  },
};

export default command;
