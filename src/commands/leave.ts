import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { Command } from "../bot/types.js";
import { getDb } from "../integrations/firestore/client.js";
import { getTeam } from "../integrations/firestore/teams.js";
import { removeMembers } from "../services/team-members.js";
import { EMBED_AUTHOR, EMBED_IMAGES, errorEmbed } from "../utils/embeds.js";
import { logger } from "../utils/logger.js";
import { getQuizDate } from "../utils/quiz-date.js";

const tags = { command: "leave" };
const CONFIRMATION_TIMEOUT_MS = 60_000;

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("leave")
    .setDescription("Leave your current quiz team")
    .setDMPermission(false) as SlashCommandBuilder,

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
      await interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guild = interaction.guild;
    const member = interaction.member as GuildMember;

    // Admins should use /delete-team instead
    if (member.permissions.has(PermissionFlagsBits.Administrator)) {
      const adminEmbed = new EmbedBuilder()
        .setAuthor(EMBED_AUTHOR)
        .setTitle("Error 400: This is not the command you are looking for...")
        .setColor(0xe74c3c)
        .setImage(EMBED_IMAGES.adminLeave);
      await interaction.editReply({ embeds: [adminEmbed] });
      return;
    }

    // Find user's team role
    const teamRole = member.roles.cache.find((r) => r.name.startsWith("Team: "));
    logger.info({ ...tags, user: interaction.user.tag, team: teamRole?.name ?? "none" }, `${interaction.user.tag} attempting to leave ${teamRole?.name ?? "no team"}`);
    if (!teamRole) {
      await interaction.editReply({
        embeds: [errorEmbed("Not In a Team", "You are not currently in a team.")],
      });
      return;
    }

    // Check this wouldn't leave an empty team
    await guild.members.fetch();
    const roleMembers = guild.members.cache.filter((m) => m.roles.cache.has(teamRole.id));
    if (roleMembers.size < 2) {
      await interaction.editReply({
        embeds: [
          errorEmbed(
            "Would Leave Empty Team",
            "You are the only member. Ask an admin to use `/delete-team` instead.",
          ),
        ],
      });
      return;
    }

    // Check user is not the captain
    const captainRole = guild.roles.cache.find((r) => r.name === "Team Captain");
    if (captainRole && member.roles.cache.has(captainRole.id)) {
      await interaction.editReply({
        embeds: [
          errorEmbed(
            "Cannot Leave as Captain",
            "You are the team captain. Use `/team promote-to-captain` first to transfer captaincy, then leave.",
          ),
        ],
      });
      return;
    }

    // Confirmation
    const teamCaptain = captainRole
      ? roleMembers.find((m) => m.roles.cache.has(captainRole.id))
      : undefined;
    const otherMembers = roleMembers.filter((m) => m.id !== member.id && m.id !== teamCaptain?.id);

    const confirmEmbed = new EmbedBuilder()
      .setAuthor(EMBED_AUTHOR)
      .setColor(teamRole.color)
      .setTitle(`Leave ${teamRole.name}?`)
      .addFields(
        { name: "Team", value: teamRole.name },
        { name: "Captain", value: teamCaptain ? `${teamCaptain}` : "Unknown" },
        ...(otherMembers.size > 0
          ? [
              {
                name: "Remaining Members",
                value: [...otherMembers.values()].map((m) => `${m}`).join("\n"),
              },
            ]
          : []),
      );

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("confirm")
        .setLabel("Leave Team")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId("cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
    );

    await interaction.editReply({
      content: "Are you sure you want to leave your team?",
      embeds: [confirmEmbed],
      components: [row],
    });

    try {
      const reply = await interaction.fetchReply().then((msg) =>
        msg.awaitMessageComponent({
          filter: (i) => i.user.id === interaction.user.id,
          time: CONFIRMATION_TIMEOUT_MS,
        }),
      );
      await reply.deferUpdate();

      if (reply.customId === "cancel") {
        logger.info({ ...tags, user: interaction.user.tag, team: teamRole.name }, `${interaction.user.tag} cancelled leaving ${teamRole.name}`);
        await interaction.editReply({ content: "Cancelled.", embeds: [], components: [] });
        return;
      }

      logger.info({ ...tags, user: interaction.user.tag, team: teamRole.name }, `${interaction.user.tag} confirmed leaving ${teamRole.name}`);
      const db = getDb();
      const quizDate = getQuizDate();
      const teamName = teamRole.name.replace("Team: ", "");
      const ctx = { guild, db, quizDate, teamName, teamRole };

      const result = await removeMembers(ctx, [member]);

      if (!result.ok) {
        logger.warn({ ...tags, error: result.error, user: interaction.user.tag, team: teamRole.name }, `Failed to remove ${interaction.user.tag} from ${teamRole.name}`);
        await interaction.editReply({
          embeds: [errorEmbed("Failed", result.error)],
          components: [],
        });
        return;
      }

      logger.info({ ...tags, user: interaction.user.tag, team: teamRole.name }, `${interaction.user.tag} left ${teamRole.name}`);
      await interaction.editReply({
        content: `You have left ${teamRole.name}.`,
        embeds: [],
        components: [],
      });

      // Notify the team channel
      const teamDoc = await getTeam(db, guild.id, quizDate, teamName);
      const teamChannel = teamDoc.ok ? guild.channels.cache.get(teamDoc.data.textChannelId) : undefined;
      if (teamChannel && "send" in teamChannel && interaction.channelId !== teamChannel.id) {
        await teamChannel.send({ content: `${interaction.user} has left the team.` });
      }
    } catch (e: unknown) {
      const isTimeout = e instanceof Error && e.message.includes("reason: time");
      if (isTimeout) {
        await interaction.editReply({ content: "Timed out.", embeds: [], components: [] });
      } else {
        logger.error({ ...tags, error: e }, "Leave command error");
        await interaction.editReply({
          embeds: [errorEmbed("Error", "Something went wrong.")],
          components: [],
        });
      }
    }
  },
};

export default command;
