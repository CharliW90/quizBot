import type { Firestore } from "firebase-admin/firestore";
import type { EmbedBuilder, Guild } from "discord.js";
import { getAdminChannel } from "../integrations/firestore/guild-config.js";
import { logger } from "./logger.js";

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
      logger.warn({ guildId: guild.id, channelId: result.data }, "[notify-admin] Admin channel missing or not text-based");
      return;
    }
    await channel.send({ embeds: [embed] });
  } catch {
    logger.warn({ guildId: guild.id, channelId: result.data }, "[notify-admin] Failed to send to admin channel");
  }
}
