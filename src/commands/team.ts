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
import { checkMembersRegistered } from "../integrations/firestore/members.js";
import { getTeam } from "../integrations/firestore/teams.js";
import { addMembers, removeMembers, promoteToCaptain } from "../services/team-members.js";
import { EMBED_AUTHOR, errorEmbed, successEmbed } from "../utils/embeds.js";
import { logger } from "../utils/logger.js";
import { getQuizDate } from "../utils/quiz-date.js";

const tags = { command: "team" };
const CONFIRMATION_TIMEOUT_MS = 60_000;

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("team")
    .setDescription("Manage a team")
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName("add-member")
        .setDescription("Add a new member to the team")
        .addStringOption((opt) =>
          opt
            .setName("team")
            .setDescription("The team to modify")
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addUserOption((opt) =>
          opt.setName("member").setDescription("The member to add").setRequired(true),
        )
        .addUserOption((opt) => opt.setName("member-2").setDescription("Another member to add"))
        .addUserOption((opt) => opt.setName("member-3").setDescription("Another member to add")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove-member")
        .setDescription("Remove a member from the team")
        .addStringOption((opt) =>
          opt
            .setName("team")
            .setDescription("The team to modify")
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addUserOption((opt) =>
          opt.setName("member").setDescription("The member to remove").setRequired(true),
        )
        .addUserOption((opt) => opt.setName("member-2").setDescription("Another member to remove"))
        .addUserOption((opt) => opt.setName("member-3").setDescription("Another member to remove")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("promote-to-captain")
        .setDescription("Promote a team member to team captain")
        .addStringOption((opt) =>
          opt
            .setName("team")
            .setDescription("The team to modify")
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addUserOption((opt) =>
          opt.setName("member").setDescription("The new captain").setRequired(true),
        ),
    ) as unknown as SlashCommandBuilder,

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused();
    const guild = interaction.guild!;
    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false;

    const teamRoles = guild.roles.cache.filter((r) => r.name.startsWith("Team: "));
    const userRoleIds = (interaction.member as GuildMember).roles.cache;

    const manageable = teamRoles.filter((role) => isAdmin || userRoleIds.has(role.id));

    const filtered = manageable.filter((r) => r.name.toLowerCase().includes(focused.toLowerCase()));

    await interaction.respond(
      [...filtered.values()].slice(0, 25).map((r) => ({
        name: r.name.replace("Team: ", ""),
        value: r.name,
      })),
    );
  },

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
    const db = getDb();
    const quizDate = getQuizDate();
    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false;

    // Resolve team role - try by name first, fall back to Firestore + stored ID
    const teamInput = interaction.options.getString("team", true);
    const teamName = teamInput.replace("Team: ", "");

    let teamRole = guild.roles.cache.find((r) => r.name === `Team: ${teamName}`);
    if (!teamRole) {
      const teamResult = await getTeam(db, guild.id, quizDate, teamName);
      if (teamResult.ok) {
        teamRole = guild.roles.cache.get(teamResult.data.roleId);
      }
    }
    if (!teamRole) {
      await interaction.editReply({
        embeds: [errorEmbed("Team Not Found", `Could not find team "${teamName}"`)],
      });
      return;
    }

    // Permission check: must be admin or captain of this team
    const captainRole = guild.roles.cache.find((r) => r.name === "Team Captain");
    const memberRoles = (interaction.member as GuildMember).roles.cache;
    const isTeamCaptain =
      captainRole && memberRoles.has(captainRole.id) && memberRoles.has(teamRole.id);

    if (!isAdmin && !isTeamCaptain) {
      await interaction.editReply({
        embeds: [
          errorEmbed("Permission Denied", `You are not the Team Captain of ${teamRole.name}`),
        ],
      });
      return;
    }

    // Collect members
    const members: GuildMember[] = [];
    for (const key of ["member", "member-2", "member-3"]) {
      const m = interaction.options.getMember(key) as GuildMember | null;
      if (m) members.push(m);
    }

    // Validate no bots or admins
    const bots = members.filter((m) => m.user.bot);
    const admins = members.filter((m) => m.permissions.has(PermissionFlagsBits.Administrator));
    if (bots.length > 0 || admins.length > 0) {
      const issues: string[] = [];
      if (bots.length > 0) issues.push(`Bots cannot be team members: ${bots.join(", ")}`);
      if (admins.length > 0) issues.push(`Admins cannot be team members: ${admins.join(", ")}`);
      await interaction.editReply({ embeds: [errorEmbed("Invalid Members", issues.join("\n"))] });
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    // Validate membership state before modifying the team
    if (subcommand === "add-member" || subcommand === "remove-member") {
      const memberIds = members.map((m) => m.id);
      const registeredResult = await checkMembersRegistered(db, guild.id, quizDate, memberIds);
      const registered = registeredResult.ok ? registeredResult.data : [];

      if (subcommand === "add-member") {
        if (registered.length > 0) {
          const lines = registered.map(
            (c) => `<@${c.userId}> is already on team "${c.teamName}"`,
          );
          await interaction.editReply({
            embeds: [errorEmbed("Already Registered", lines.join("\n"))],
          });
          return;
        }
      } else {
        const targetTeam = teamName.toLowerCase();
        const invalid = memberIds.filter((id) => {
          const entry = registered.find((r) => r.userId === id);
          return !entry || entry.teamName !== targetTeam;
        });
        if (invalid.length > 0) {
          const lines = invalid.map((id) => {
            const entry = registered.find((r) => r.userId === id);
            return entry
              ? `<@${id}> is on team "${entry.teamName}", not "${teamName}"`
              : `<@${id}> is not on any team`;
          });
          await interaction.editReply({
            embeds: [errorEmbed("Not On Team", lines.join("\n"))],
          });
          return;
        }
      }
    }

    // Find current team composition
    await guild.members.fetch();
    const roleMembers = guild.members.cache.filter((m) => m.roles.cache.has(teamRole.id));
    const teamCaptain = captainRole
      ? roleMembers.find((m) => m.roles.cache.has(captainRole.id))
      : undefined;

    logger.info(
      { ...tags, subcommand, teamName, members: members.map((m) => m.user.tag) },
      `${subcommand} on "${teamName}" - members: ${members.map((m) => m.user.tag).join(", ")}`,
    );

    // Confirmation embed
    const confirmEmbed = new EmbedBuilder()
      .setAuthor(EMBED_AUTHOR)
      .setColor(teamRole.color)
      .setTitle("Team Amendment")
      .addFields(
        { name: "Team", value: teamRole.name },
        { name: "Captain", value: teamCaptain ? `${teamCaptain}` : "Unknown" },
        { name: formatSubcommandLabel(subcommand), value: members.map((m) => `${m}`).join("\n") },
      );

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("confirm")
        .setLabel("Update Team")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("cancel").setLabel("Cancel").setStyle(ButtonStyle.Danger),
    );

    await interaction.editReply({
      content: "Please review your amendments and confirm.",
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
        logger.info({ ...tags, subcommand, teamName, user: interaction.user.tag }, `${interaction.user.tag} cancelled ${subcommand} on "${teamName}"`);
        await interaction.editReply({ content: "Action cancelled.", embeds: [], components: [] });
        return;
      }

      const memberTags = members.map((m) => m.user.tag).join(", ");
      logger.info({ ...tags, subcommand, teamName, user: interaction.user.tag, members: members.map((m) => m.user.tag) }, `${interaction.user.tag} confirmed ${subcommand} [${memberTags}] on "${teamName}"`);
      await interaction.editReply({ content: "Updating team...", embeds: [], components: [] });

      const ctx = { guild, db, quizDate, teamName, teamRole };

      let result;
      if (subcommand === "add-member") {
        result = await addMembers(ctx, members);
      } else if (subcommand === "remove-member") {
        result = await removeMembers(ctx, members);
      } else {
        if (!teamCaptain) {
          await interaction.editReply({
            embeds: [errorEmbed("Error", "Could not find current team captain")],
          });
          return;
        }
        result = await promoteToCaptain(ctx, teamCaptain, members[0]);
      }

      if (!result.ok) {
        logger.warn({ ...tags, error: result.error, subcommand, teamName, user: interaction.user.tag, members: members.map((m) => m.user.tag) }, `Failed to ${subcommand} [${memberTags}] on "${teamName}"`);
        await interaction.editReply({ embeds: [errorEmbed("Update Failed", result.error)] });
        return;
      }

      logger.info({ ...tags, subcommand, teamName, user: interaction.user.tag, members: members.map((m) => m.user.tag) }, `${interaction.user.tag} ${subcommand} [${memberTags}] complete for "${teamName}"`);

      const memberNames = members.map((m) => `${m}`).join(", ");
      const summary = formatSuccessSummary(subcommand, teamRole.name, memberNames);

      if (interaction.channel && "send" in interaction.channel) {
        await interaction.channel.send({ embeds: [successEmbed(summary.title, summary.description)] });
      }
      await interaction.deleteReply();
    } catch (e: unknown) {
      const isTimeout = e instanceof Error && e.message.includes("reason: time");
      if (isTimeout) {
        await interaction.editReply({
          content: "Timed out - no response received within 60 seconds.",
          embeds: [],
          components: [],
        });
      } else {
        logger.error({ ...tags, error: e }, "Team command error");
        await interaction.editReply({
          embeds: [errorEmbed("Error", "Something went wrong. Please try again.")],
          components: [],
        });
      }
    }
  },
};

function formatSuccessSummary(subcommand: string, roleName: string, memberNames: string): { title: string; description: string } {
  switch (subcommand) {
    case "add-member":
      return { title: `Members Added to ${roleName}`, description: memberNames };
    case "remove-member":
      return { title: `Members Removed from ${roleName}`, description: memberNames };
    case "promote-to-captain":
      return { title: `New Captain for ${roleName}`, description: memberNames };
    default:
      return { title: `${roleName} Updated`, description: memberNames };
  }
}

function formatSubcommandLabel(subcommand: string): string {
  switch (subcommand) {
    case "add-member":
      return "Adding";
    case "remove-member":
      return "Removing";
    case "promote-to-captain":
      return "Promoting to Captain";
    default:
      return subcommand;
  }
}

export default command;
