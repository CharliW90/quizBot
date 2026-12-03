import type { Firestore } from "firebase-admin/firestore";
import type { Guild, Role } from "discord.js";
import { ok, err, type Result } from "../utils/result.js";
import { deleteTeam as deleteTeamDoc } from "../integrations/firestore/teams.js";
import { deleteTeamMembers } from "../integrations/firestore/members.js";
import { deleteAliasesForTeam } from "../integrations/firestore/aliases.js";
import type { Team } from "../integrations/firestore/teams.js";
import { logger } from "../utils/logger.js";

const tags = { service: "delete-team" };

export interface DeleteTeamContext {
  guild: Guild;
  db: Firestore;
  quizDate: string;
}

export interface DeleteTeamResult {
  deletedRole: string;
  deletedChannels: string[];
  removedMemberCount: number;
  firestoreErrors: string[];
}

export async function deleteTeamByRole(
  ctx: DeleteTeamContext,
  teamRole: Role,
  team: Team,
): Promise<Result<DeleteTeamResult>> {
  const guild = ctx.guild;

  try {
    const teamMembers = guild.members.cache.filter((m) => m.roles.cache.has(teamRole.id));
    const memberIds = teamMembers.map((m) => m.id);

    const teamsRole = guild.roles.cache.find((r) => r.name === "Teams");
    const captainRole = guild.roles.cache.find((r) => r.name === "Team Captain");

    const roleRemovals = teamMembers.map((m) => m.roles.remove(teamRole));
    if (teamsRole) {
      const needsTeamsRemoved = teamMembers.filter(
        (m) => !m.roles.cache.some((r) => r.name.startsWith("Team: ") && r.id !== teamRole.id),
      );
      roleRemovals.push(...needsTeamsRemoved.map((m) => m.roles.remove(teamsRole)));
    }
    if (captainRole) {
      const captains = teamMembers.filter((m) => m.roles.cache.has(captainRole.id));
      roleRemovals.push(...captains.map((m) => m.roles.remove(captainRole)));
    }
    await Promise.all(roleRemovals);
    logger.info({ ...tags, teamName: team.name, memberCount: teamMembers.size }, "Removed roles from members");

    const deletedChannels: string[] = [];
    for (const channelId of [team.textChannelId, team.voiceChannelId]) {
      const channel = guild.channels.cache.get(channelId);
      if (channel) {
        await channel.delete();
        deletedChannels.push(channel.name);
      }
    }
    logger.info({ ...tags, teamName: team.name, deletedChannels }, "Deleted channels");

    await teamRole.delete();
    logger.info({ ...tags, teamName: team.name, roleId: teamRole.id }, "Deleted team role");

    const firestoreErrors: string[] = [];

    const membersResult = await deleteTeamMembers(ctx.db, guild.id, ctx.quizDate, [...memberIds]);
    if (!membersResult.ok) firestoreErrors.push(`Failed to delete members: ${membersResult.error}`);

    const aliasesResult = await deleteAliasesForTeam(ctx.db, guild.id, ctx.quizDate, team.name);
    if (!aliasesResult.ok) firestoreErrors.push(`Failed to delete aliases: ${aliasesResult.error}`);

    const teamDocResult = await deleteTeamDoc(ctx.db, guild.id, ctx.quizDate, team.name);
    if (!teamDocResult.ok) firestoreErrors.push(`Failed to delete team doc: ${teamDocResult.error}`);

    if (firestoreErrors.length > 0) {
      logger.warn({ ...tags, teamName: team.name, firestoreErrors }, "Firestore cleanup partially failed");
    } else {
      logger.info({ ...tags, teamName: team.name }, "Firestore cleanup complete");
    }

    return ok({
      deletedRole: teamRole.name,
      deletedChannels,
      removedMemberCount: teamMembers.size,
      firestoreErrors,
    });
  } catch (error) {
    logger.error({ ...tags, error }, "deleteTeamByRole failed");
    return err(error instanceof Error ? error.message : "Failed to delete team");
  }
}
