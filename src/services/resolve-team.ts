import type { Guild, Role, TextChannel, VoiceChannel } from "discord.js";
import type { Team } from "../integrations/firestore/teams.js";
import { logger } from "../utils/logger.js";

const tags = { service: "resolve-team" };

export type MissingResource = "role" | "textChannel" | "voiceChannel";

export interface TeamResources {
  role: Role | null;
  textChannel: TextChannel | null;
  voiceChannel: VoiceChannel | null;
  missing: MissingResource[];
}

export async function resolveTeamResources(guild: Guild, team: Team): Promise<TeamResources> {
  const role = (guild.roles.cache.get(team.roleId) as Role | undefined) ?? null;
  const textChannel =
    (guild.channels.cache.get(team.textChannelId) as TextChannel | undefined) ?? null;
  const voiceChannel =
    (guild.channels.cache.get(team.voiceChannelId) as VoiceChannel | undefined) ?? null;

  const missing: MissingResource[] = [];
  if (!role) missing.push("role");
  if (!textChannel) missing.push("textChannel");
  if (!voiceChannel) missing.push("voiceChannel");

  if (missing.length > 0) {
    logger.warn({ ...tags, teamName: team.name, roleId: team.roleId, textChannelId: team.textChannelId, voiceChannelId: team.voiceChannelId, missing }, "Team has missing Discord resources");
  } else {
    logger.info({ ...tags, teamName: team.name }, "All Discord resources resolved");
  }

  return { role, textChannel, voiceChannel, missing };
}
