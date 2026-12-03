import type { Firestore } from "firebase-admin/firestore";
import type {
  CategoryChannel,
  Guild,
  GuildMember,
  Role,
  TextChannel,
  VoiceChannel,
} from "discord.js";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { ok, err, type Result } from "../utils/result.js";
import { textifyTeamName } from "../utils/textify.js";
import { sanitizeForFirestore } from "../utils/sanitize.js";
import { getQuiz, createQuiz, checkQuizNotEnded } from "../integrations/firestore/quiz.js";
import { addTeamMember } from "../integrations/firestore/users.js";
import { logger } from "../utils/logger.js";

const tags = { service: "register-team" };

export interface RegisterTeamInput {
  teamName: string;
  captain: GuildMember;
  members: GuildMember[];
  color: number;
}

export interface RegisterTeamContext {
  guild: Guild;
  db: Firestore;
  quizDate: string;
  botRoleName: string;
  categoryName: string;
}

export interface RegistrationResult {
  role: Role;
  textChannel: TextChannel;
  voiceChannel: VoiceChannel;
  textifiedName: string;
}

type Undoable =
  { type: "role"; resource: Role } | { type: "channel"; resource: TextChannel | VoiceChannel };

export async function registerTeam(
  input: RegisterTeamInput,
  ctx: RegisterTeamContext,
): Promise<Result<RegistrationResult>> {
  const history: Undoable[] = [];
  const allMembers = [input.captain, ...input.members];
  const allMemberIds = allMembers.map((m) => m.id);
  const textifiedName = textifyTeamName(input.teamName);

  const guard = await checkQuizNotEnded(ctx.db, ctx.guild.id, ctx.quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, teamName: input.teamName, quizDate: ctx.quizDate }, "Registration blocked - quiz has ended");
    return guard;
  }

  try {
    // 1. Create team role
    const role = await ctx.guild.roles.create({
      name: `Team: ${input.teamName}`,
      colors: { primaryColor: input.color },
      hoist: true,
      mentionable: true,
    });
    history.push({ type: "role", resource: role });
    logger.info({ ...tags, teamName: input.teamName, roleId: role.id }, "Created team role");

    // 2. Assign roles
    const teamsRole = ctx.guild.roles.cache.find((r) => r.name === "Teams");
    const captainRole = ctx.guild.roles.cache.find((r) => r.name === "Team Captain");

    const roleAssignments = allMembers.map((m) => m.roles.add(role));
    if (teamsRole) {
      roleAssignments.push(...allMembers.map((m) => m.roles.add(teamsRole)));
    }
    if (captainRole) {
      roleAssignments.push(input.captain.roles.add(captainRole));
    }
    await Promise.all(roleAssignments);

    // 3. Find category
    const category = ctx.guild.channels.cache.find(
      (ch) => ch.name === ctx.categoryName && ch.type === ChannelType.GuildCategory,
    ) as CategoryChannel | undefined;

    if (!category) {
      await undo(history);
      return err(`Category "${ctx.categoryName}" not found`);
    }

    // 4. Build channel permissions
    const botRole = ctx.guild.roles.cache.find((r) => r.name === ctx.botRoleName);
    const permissionOverwrites = [
      { id: ctx.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: role.id, allow: [PermissionFlagsBits.ViewChannel] },
      ...(botRole ? [{ id: botRole.id, allow: [PermissionFlagsBits.ViewChannel] }] : []),
    ];

    // 5. Create text channel
    const textChannel = await ctx.guild.channels.create({
      name: textifiedName,
      type: ChannelType.GuildText,
      parent: category,
      permissionOverwrites,
    });
    history.push({ type: "channel", resource: textChannel as TextChannel });
    logger.info({ ...tags, teamName: input.teamName, channelName: textifiedName }, "Created text channel");

    // 6. Create voice channel
    const voiceChannel = await ctx.guild.channels.create({
      name: input.teamName,
      type: ChannelType.GuildVoice,
      parent: category,
      permissionOverwrites,
    });
    history.push({ type: "channel", resource: voiceChannel as VoiceChannel });
    logger.info({ ...tags, teamName: input.teamName, channelName: input.teamName }, "Created voice channel");

    const quizCheck = await getQuiz(ctx.db, ctx.guild.id, ctx.quizDate);
    if (!quizCheck.ok) {
      logger.info({ ...tags, teamName: input.teamName, quizDate: ctx.quizDate }, "No existing quiz found, creating new quiz entry");
      await createQuiz(ctx.db, ctx.guild.id, ctx.quizDate);
    }

    // 8. Firestore batch: team doc + aliases + members (atomic)
    const batch = ctx.db.batch();
    const sanitizedName = sanitizeForFirestore(input.teamName);

    batch.set(
      ctx.db.collection(`guilds/${ctx.guild.id}/quizzes/${ctx.quizDate}/teams`).doc(sanitizedName),
      {
        name: input.teamName,
        captain: input.captain.id,
        members: allMemberIds,
        roleId: role.id,
        textChannelId: textChannel.id,
        voiceChannelId: voiceChannel.id,
        color: input.color,
        registeredAt: new Date().toISOString(),
      },
    );

    const aliases: Record<string, string> = {};
    if (textifiedName !== input.teamName.toLowerCase()) {
      aliases[textifiedName] = input.teamName.toLowerCase();
    }
    if (sanitizedName !== input.teamName.toLowerCase()) {
      aliases[sanitizedName] = input.teamName.toLowerCase();
    }
    if (Object.keys(aliases).length > 0) {
      batch.set(
        ctx.db.doc(`guilds/${ctx.guild.id}/quizzes/${ctx.quizDate}/maps/teamsAliases`),
        aliases,
        { merge: true },
      );
    }

    const memberUpdates: Record<string, string> = {};
    for (const id of allMemberIds) memberUpdates[id] = input.teamName.toLowerCase();
    batch.set(
      ctx.db.doc(`guilds/${ctx.guild.id}/quizzes/${ctx.quizDate}/maps/teamsMembers`),
      memberUpdates,
      { merge: true },
    );

    await batch.commit();
    logger.info({ ...tags, teamName: input.teamName }, "Firestore batch committed");

    // 10. User tracking (non-critical, same as V3)
    try {
      const userWrites = allMembers.map((m) =>
        addTeamMember(
          ctx.db,
          m.id,
          m.user.username,
          m.displayName,
          ctx.guild.id,
          ctx.guild.name,
          ctx.guild.ownerId,
          input.teamName,
        ),
      );
      await Promise.all(userWrites);
    } catch (userError) {
      logger.warn({ ...tags, error: userError }, "User tracking failed (non-critical)");
    }

    logger.info({ ...tags, teamName: input.teamName, memberCount: allMembers.length }, "Registration complete");

    return ok({
      role,
      textChannel: textChannel as TextChannel,
      voiceChannel: voiceChannel as VoiceChannel,
      textifiedName,
    });
  } catch (error) {
    logger.error({ ...tags, error }, "Registration failed - rolling back");
    await undo(history);
    const message = error instanceof Error ? error.message : "Registration failed";
    return err(message);
  }
}

async function undo(history: Undoable[]): Promise<void> {
  logger.info({ ...tags, steps: history.length }, "Rolling back registration");
  for (const entry of history.reverse()) {
    try {
      await entry.resource.delete();
    } catch (undoError) {
      logger.error({ ...tags, undoError, type: entry.type }, "Rollback step failed");
    }
  }
}
