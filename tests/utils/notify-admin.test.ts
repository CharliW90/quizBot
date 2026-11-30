import { describe, it, expect, vi, beforeEach } from "vitest";
import { EmbedBuilder } from "discord.js";

vi.mock("../../src/integrations/firestore/guild-config.js", () => ({
  getAdminChannel: vi.fn(),
}));

import { getAdminChannel } from "../../src/integrations/firestore/guild-config.js";
import { notifyAdminChannel } from "../../src/utils/notify-admin.js";

const mockGetAdminChannel = vi.mocked(getAdminChannel);

function mockGuild(channelResult?: { send: ReturnType<typeof vi.fn> } | null) {
  return {
    id: "guild-1",
    channels: {
      fetch: vi.fn(async () => channelResult),
    },
  } as any;
}

describe("notifyAdminChannel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends embed to the admin channel", async () => {
    const send = vi.fn();
    const guild = mockGuild({ send });
    mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-admin" });

    const embed = new EmbedBuilder().setTitle("Test");
    await notifyAdminChannel("mock-db" as any, guild, embed);

    expect(guild.channels.fetch).toHaveBeenCalledWith("ch-admin");
    expect(send).toHaveBeenCalledWith({ embeds: [embed] });
  });

  it("does nothing when no admin channel is configured", async () => {
    const guild = mockGuild();
    mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });

    await notifyAdminChannel("mock-db" as any, guild, new EmbedBuilder());

    expect(guild.channels.fetch).not.toHaveBeenCalled();
  });

  it("does nothing when getAdminChannel fails", async () => {
    const guild = mockGuild();
    mockGetAdminChannel.mockResolvedValue({ ok: false, error: "Firestore error" });

    await notifyAdminChannel("mock-db" as any, guild, new EmbedBuilder());

    expect(guild.channels.fetch).not.toHaveBeenCalled();
  });

  it("handles deleted admin channel gracefully", async () => {
    const guild = mockGuild(null);
    mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-deleted" });

    await expect(
      notifyAdminChannel("mock-db" as any, guild, new EmbedBuilder()),
    ).resolves.toBeUndefined();
  });

  it("handles channel fetch throwing gracefully", async () => {
    const guild = {
      id: "guild-1",
      channels: {
        fetch: vi.fn(async () => { throw new Error("Unknown channel"); }),
      },
    } as any;
    mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-gone" });

    await expect(
      notifyAdminChannel("mock-db" as any, guild, new EmbedBuilder()),
    ).resolves.toBeUndefined();
  });

  it("handles channel without send method gracefully", async () => {
    const guild = mockGuild({ name: "voice-channel" } as any);
    mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-voice" });

    await expect(
      notifyAdminChannel("mock-db" as any, guild, new EmbedBuilder()),
    ).resolves.toBeUndefined();
  });
});
