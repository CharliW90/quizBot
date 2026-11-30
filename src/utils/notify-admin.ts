import type { Firestore } from "firebase-admin/firestore";
import type { EmbedBuilder, Guild } from "discord.js";
import { getAdminChannel } from "../integrations/firestore/guild-config.js";
import { logger } from "./logger.js";

const tags = { service: "notify-admin" };

export async function notifyAdminChannel(
  db: Firestore,
  guild: Guild,
  embed: EmbedBuilder,
): Promise<void> {
  const result = await getAdminChannel(db, guild.id);
  if (!result.ok || !result.data) return;

  try {
    const channel = await guild.channels.fetch(result.data);
    if (!channel || !("send" in channel)) {
      logger.warn({ ...tags, guildId: guild.id, channelId: result.data }, "Admin channel missing or not text-based");
      return;
    }
    await channel.send({ embeds: [embed] });
  } catch {
    logger.warn({ ...tags, guildId: guild.id, channelId: result.data }, "Failed to send to admin channel");
  }
}
