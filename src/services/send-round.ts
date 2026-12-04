import type { Firestore } from "firebase-admin/firestore";
import type { Guild } from "discord.js";
import { EmbedBuilder } from "discord.js";
import { ok, type Result } from "../utils/result.js";
import { getRound, publishRound } from "../integrations/firestore/rounds.js";
import type { TeamResponse } from "../integrations/firestore/rounds.js";
import { getAliases } from "../integrations/firestore/aliases.js";
import { listTeams } from "../integrations/firestore/teams.js";
import type { Team } from "../integrations/firestore/teams.js";
import { EMBED_AUTHOR, EMBED_IMAGES, getMedalUrl } from "../utils/embeds.js";
import { logger } from "../utils/logger.js";

const tags = { service: "send-round" };

export interface SendSuccess {
  teamName: string;
  formName: string;
}

export interface SendFailure {
  teamName: string;
  reason: string;
}

export interface MissingTeam {
  teamName: string;
}

export interface SkippedTeam {
  teamName: string;
}

export interface SendRoundResult {
  successes: SendSuccess[];
  failures: SendFailure[];
  missingTeams: MissingTeam[];
  skipped: SkippedTeam[];
}

interface SendRoundInput {
  db: Firestore;
  guildId: string;
  quizDate: string;
  roundNumber: number;
  guild: Guild;
}

function buildTeamEmbed(
  teamName: string,
  roundNumber: number,
  response: TeamResponse,
  color: number,
): EmbedBuilder {
  const lines = response.answers.map((a, i) => {
    const icon = a.correct ? "✅" : "❌";
    return `${icon} Q${i + 1}: ${a.answer} (${a.score}pt${a.score !== 1 ? "s" : ""})`;
  });

  const correctCount = response.answers.filter((a) => a.correct).length;
  const medalUrl = getMedalUrl(correctCount, response.answers.length);

  return new EmbedBuilder()
    .setAuthor({ name: `Virtual Quizzes - Round ${roundNumber}`, iconURL: EMBED_AUTHOR.iconURL, url: EMBED_AUTHOR.url })
    .setTitle(teamName)
    .setDescription(lines.join("\n"))
    .addFields({ name: "Total Score", value: String(response.score), inline: true })
    .setThumbnail(medalUrl)
    .setImage(EMBED_IMAGES.banner)
    .setColor(color || 0x7289da);
}

export async function sendRound(input: SendRoundInput): Promise<Result<SendRoundResult>> {
  const { db, guildId, quizDate, roundNumber, guild } = input;
  logger.info({ ...tags, roundNumber, guildId }, "Starting send");

  const roundResult = await getRound(db, guildId, quizDate, roundNumber);
  if (!roundResult.ok) {
    logger.warn({ ...tags, roundNumber, guildId, quizDate }, "Failed to load round data");
    return roundResult;
  }

  const aliasResult = await getAliases(db, guildId, quizDate);
  const aliases = aliasResult.ok ? aliasResult.data : {};
  logger.info({ ...tags, roundNumber, aliasCount: Object.keys(aliases).length }, "Loaded aliases");

  const teamsResult = await listTeams(db, guildId, quizDate);
  if (!teamsResult.ok) {
    logger.warn({ ...tags, guildId, quizDate }, "Failed to list teams");
    return teamsResult;
  }

  const teamsByName = new Map<string, Team>();
  for (const team of teamsResult.data) {
    teamsByName.set(team.name.toLowerCase(), team);
  }

  const alreadyDelivered = new Set(roundResult.data.deliveredTo ?? []);
  const isResend = roundResult.data.publishedAt !== null;

  const successes: SendSuccess[] = [];
  const failures: SendFailure[] = [];
  const skipped: SkippedTeam[] = [];

  for (const [formName, response] of Object.entries(roundResult.data.responses)) {
    const resolvedName = aliases[formName] ?? formName;
    const team = teamsByName.get(resolvedName.toLowerCase());

    if (!team) {
      const reason = `"${formName}" not registered - use /correction to fix`;
      failures.push({ teamName: resolvedName, reason });
      logger.warn({ ...tags, teamName: resolvedName, reason }, "Failed to send to team");
      continue;
    }

    if (isResend && alreadyDelivered.has(team.name)) {
      skipped.push({ teamName: team.name });
      logger.info({ ...tags, teamName: team.name, roundNumber }, "Skipped - already delivered");
      continue;
    }

    try {
      const channel = await guild.channels.fetch(team.textChannelId);
      if (!channel || !("send" in channel)) {
        const reason = "Text channel no longer exists or bot cannot access it";
        failures.push({ teamName: team.name, reason });
        logger.warn({ ...tags, teamName: team.name, reason }, "Failed to send to team");
        continue;
      }

      const embed = buildTeamEmbed(team.name, roundNumber, response, team.color);
      await channel.send({ embeds: [embed] });
      successes.push({ teamName: team.name, formName });
      logger.info({ ...tags, teamName: team.name, roundNumber }, "Sent results to team");
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Unknown error";
      const reason = `Failed to send to channel: ${message}`;
      failures.push({ teamName: team.name, reason });
      logger.warn({ ...tags, teamName: team.name, reason }, "Failed to send to team");
    }
  }

  const handledTeamNames = new Set([
    ...successes.map((s) => s.teamName),
    ...failures.map((f) => f.teamName),
    ...skipped.map((s) => s.teamName),
  ]);
  const missingTeams: MissingTeam[] = teamsResult.data
    .filter((t) => !handledTeamNames.has(t.name))
    .map((t) => ({ teamName: t.name }));

  if (missingTeams.length > 0) {
    logger.warn(
      { ...tags, roundNumber, missingTeams: missingTeams.map((m) => m.teamName) },
      "Registered teams did not receive results",
    );
  }

  if (successes.length > 0) {
    const newlyDelivered = successes.map((s) => s.teamName);
    await publishRound(db, guildId, quizDate, roundNumber, newlyDelivered);
  }

  logger.info({ ...tags, roundNumber, successes: successes.length, failures: failures.length, skipped: skipped.length, missing: missingTeams.length }, "Send complete");

  return ok({ successes, failures, missingTeams, skipped });
}
