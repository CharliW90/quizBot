import type { Firestore } from "firebase-admin/firestore";
import type { Guild, GuildMember, Role } from "discord.js";
import { ok, err, type Result } from "../utils/result.js";
import { setTeamMembers, deleteTeamMembers } from "../integrations/firestore/members.js";
import { updateTeam } from "../integrations/firestore/teams.js";
import { logger } from "../utils/logger.js";

const tags = { service: "team-members" };

export interface TeamMemberContext {
  guild: Guild;
  db: Firestore;
  quizDate: string;
  teamName: string;
  teamRole: Role;
}

export async function addMembers(
  ctx: TeamMemberContext,
  members: GuildMember[],
): Promise<Result<void>> {
  const teamsRole = ctx.guild.roles.cache.find((r) => r.name === "Teams");

  try {
    const roleAssignments = members.map((m) => m.roles.add(ctx.teamRole));
    if (teamsRole) {
      roleAssignments.push(...members.map((m) => m.roles.add(teamsRole)));
    }
    await Promise.all(roleAssignments);
    logger.info({ ...tags, teamName: ctx.teamName, memberIds: members.map((m) => m.id) }, "Added members to roles");

    const memberIds = members.map((m) => m.id);
    await setTeamMembers(ctx.db, ctx.guild.id, ctx.quizDate, ctx.teamName.toLowerCase(), memberIds);
    logger.info({ ...tags, teamName: ctx.teamName, memberIds }, "Stored team members in Firestore");

    const teamResult = await updateTeam(ctx.db, ctx.guild.id, ctx.quizDate, ctx.teamName, {
      members: getAllTeamMemberIds(ctx),
    });
    if (!teamResult.ok) return teamResult;

    logger.info({ ...tags, teamName: ctx.teamName, addedCount: members.length }, "Add members complete");
    return ok(undefined);
  } catch (error) {
    logger.error({ ...tags, error }, "addMembers failed");
    return err(error instanceof Error ? error.message : "Failed to add members");
  }
}

export async function removeMembers(
  ctx: TeamMemberContext,
  members: GuildMember[],
): Promise<Result<void>> {
  const teamsRole = ctx.guild.roles.cache.find((r) => r.name === "Teams");

  try {
    const roleRemovals = members.map((m) => m.roles.remove(ctx.teamRole));
    if (teamsRole) {
      for (const m of members) {
        const onAnotherTeam = m.roles.cache.some(
          (r) => r.name.startsWith("Team: ") && r.id !== ctx.teamRole.id,
        );
        if (!onAnotherTeam) roleRemovals.push(m.roles.remove(teamsRole));
      }
    }
    await Promise.all(roleRemovals);
    logger.info({ ...tags, teamName: ctx.teamName, memberIds: members.map((m) => m.id) }, "Removed members from roles");

    const memberIds = members.map((m) => m.id);
    await deleteTeamMembers(ctx.db, ctx.guild.id, ctx.quizDate, memberIds);
    logger.info({ ...tags, teamName: ctx.teamName, memberIds }, "Deleted team members from Firestore");

    const remainingIds = getAllTeamMemberIds(ctx);
    const updateResult = await updateTeam(ctx.db, ctx.guild.id, ctx.quizDate, ctx.teamName, {
      members: remainingIds,
    });
    if (!updateResult.ok) {
      logger.warn({ ...tags, teamName: ctx.teamName }, "Failed to update team after member removal");
    }

    logger.info({ ...tags, teamName: ctx.teamName, removedCount: members.length }, "Remove members complete");
    return ok(undefined);
  } catch (error) {
    logger.error({ ...tags, error }, "removeMembers failed");
    return err(error instanceof Error ? error.message : "Failed to remove members");
  }
}

export async function promoteToCaptain(
  ctx: TeamMemberContext,
  currentCaptain: GuildMember,
  newCaptain: GuildMember,
): Promise<Result<void>> {
  const captainRole = ctx.guild.roles.cache.find((r) => r.name === "Team Captain");

  if (!captainRole) {
    return err("Team Captain role not found in this server");
  }

  try {
    await Promise.all([
      newCaptain.roles.add(captainRole),
      currentCaptain.roles.remove(captainRole),
    ]);
    logger.info({ ...tags, teamName: ctx.teamName, newCaptain: newCaptain.id, oldCaptain: currentCaptain.id }, "Captain promoted");

    const updateResult = await updateTeam(ctx.db, ctx.guild.id, ctx.quizDate, ctx.teamName, {
      captain: newCaptain.id,
    });
    if (!updateResult.ok) {
      logger.warn({ ...tags, teamName: ctx.teamName }, "Failed to update team captain in Firestore");
    }

    return ok(undefined);
  } catch (error) {
    logger.error({ ...tags, error }, "promoteToCaptain failed");
    return err(error instanceof Error ? error.message : "Failed to promote captain");
  }
}

function getAllTeamMemberIds(ctx: TeamMemberContext): string[] {
  return ctx.guild.members.cache.filter((m) => m.roles.cache.has(ctx.teamRole.id)).map((m) => m.id);
}
