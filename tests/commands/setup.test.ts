import { describe, it, expect, vi, beforeEach } from "vitest";
import { MessageFlags } from "discord.js";

vi.mock("../../src/integrations/firestore/client.js", () => ({
  getDb: vi.fn(() => "mock-db"),
}));

vi.mock("../../src/integrations/firestore/guild-config.js", () => ({
  getFormIds: vi.fn(),
  setFormId: vi.fn(),
  getAdminChannel: vi.fn(),
  setAdminChannel: vi.fn(),
}));

vi.mock("../../src/utils/notify-admin.js", () => ({
  notifyAdminChannel: vi.fn(),
}));

import { getFormIds, setFormId, getAdminChannel, setAdminChannel } from "../../src/integrations/firestore/guild-config.js";
import { notifyAdminChannel } from "../../src/utils/notify-admin.js";
import command from "../../src/commands/setup.js";

const mockGetFormIds = vi.mocked(getFormIds);
const mockSetFormId = vi.mocked(setFormId);
const mockGetAdminChannel = vi.mocked(getAdminChannel);
const mockSetAdminChannel = vi.mocked(setAdminChannel);
const mockNotifyAdmin = vi.mocked(notifyAdminChannel);

function mockFormInteraction(options: { round: number; form_id: string }) {
  const awaitMessageComponent = vi.fn().mockResolvedValue({ customId: "confirm", deferUpdate: vi.fn() });

  return {
    guild: {
      id: "guild-1",
      channels: { fetch: vi.fn(async () => null) },
    },
    guildId: "guild-1",
    channelId: "ch-current",
    channel: { name: "quiz-admin", send: vi.fn() },
    user: { id: "user-1" },
    options: {
      getSubcommand: vi.fn(() => "form"),
      getInteger: vi.fn((name: string) => {
        if (name === "round") return options.round;
        return null;
      }),
      getString: vi.fn((name: string) => {
        if (name === "form_id") return options.form_id;
        return null;
      }),
    },
    reply: vi.fn().mockResolvedValue({
      awaitMessageComponent,
    }),
    deferReply: vi.fn(),
    editReply: vi.fn(),
    _awaitMessageComponent: awaitMessageComponent,
  } as any;
}

function mockAdminChannelInteraction(opts?: { cancelOrTimeout?: "cancel" | "timeout" }) {
  const customId = opts?.cancelOrTimeout === "cancel" ? "cancel" : "confirm";
  const awaitMessageComponent = opts?.cancelOrTimeout === "timeout"
    ? vi.fn().mockRejectedValue(new Error("Collector received no interactions before ending with reason: time"))
    : vi.fn().mockResolvedValue({ customId, deferUpdate: vi.fn() });

  return {
    guild: {
      id: "guild-1",
      channels: {
        fetch: vi.fn(async (id: string) => {
          if (id === "ch-old") return { id: "ch-old", name: "old-admin", send: vi.fn() };
          return null;
        }),
      },
    },
    guildId: "guild-1",
    channelId: "ch-current",
    channel: { name: "quiz-admin", send: vi.fn() },
    user: { id: "user-1" },
    options: {
      getSubcommand: vi.fn(() => "admin-channel"),
    },
    reply: vi.fn().mockResolvedValue({
      awaitMessageComponent,
    }),
    editReply: vi.fn(),
    _awaitMessageComponent: awaitMessageComponent,
  } as any;
}

function mockAutocompleteInteraction(focused: string, subcommand = "form") {
  return {
    guildId: "guild-1",
    options: {
      getSubcommand: vi.fn(() => subcommand),
      getFocused: vi.fn(() => focused),
    },
    respond: vi.fn(),
  } as any;
}

describe("/setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetAdminChannel.mockResolvedValue({ ok: true, data: undefined });
    mockNotifyAdmin.mockResolvedValue(undefined);
  });

  describe("execute - form", () => {
    it("proceeds directly when admin channel is already set", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-admin" });
      mockSetFormId.mockResolvedValue({
        ok: true,
        data: { overwritten: false, previousFormId: null },
      });

      const interaction = mockFormInteraction({ round: 1, form_id: "form-abc" });
      await command.execute(interaction);

      expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
      expect(mockSetFormId).toHaveBeenCalledWith("mock-db", "guild-1", 1, "form-abc");
      expect(mockNotifyAdmin).toHaveBeenCalled();
    });

    it("asks to set admin channel when none configured", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });
      mockSetFormId.mockResolvedValue({
        ok: true,
        data: { overwritten: false, previousFormId: null },
      });

      const interaction = mockFormInteraction({ round: 1, form_id: "form-abc" });
      await command.execute(interaction);

      const replyCall = interaction.reply.mock.calls[0][0];
      expect(replyCall.content).toContain("admin");
      expect(replyCall.components).toHaveLength(1);
      expect(mockSetAdminChannel).toHaveBeenCalledWith("mock-db", "guild-1", "ch-current");
      expect(mockSetFormId).toHaveBeenCalled();
    });

    it("falls back to 'this channel' when channel has no name", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });
      mockSetFormId.mockResolvedValue({
        ok: true,
        data: { overwritten: false, previousFormId: null },
      });

      const interaction = mockFormInteraction({ round: 1, form_id: "form-abc" });
      interaction.channel = {};

      await command.execute(interaction);

      const replyCall = interaction.reply.mock.calls[0][0];
      expect(replyCall.content).toContain("this channel");
    });

    it("handles timeout during admin channel confirmation", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });
      const interaction = mockFormInteraction({ round: 1, form_id: "form-abc" });
      interaction._awaitMessageComponent.mockRejectedValue(
        new Error("Collector received no interactions before ending with reason: time"),
      );

      await command.execute(interaction);

      expect(mockSetAdminChannel).not.toHaveBeenCalled();
      expect(mockSetFormId).not.toHaveBeenCalled();
      expect(interaction.editReply).toHaveBeenCalledWith(
        expect.objectContaining({ content: "Timed out." }),
      );
    });

    it("cancels when user declines admin channel setup", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });
      const interaction = mockFormInteraction({ round: 1, form_id: "form-abc" });
      interaction._awaitMessageComponent.mockResolvedValue({ customId: "cancel", deferUpdate: vi.fn() });

      await command.execute(interaction);

      expect(mockSetAdminChannel).not.toHaveBeenCalled();
      expect(mockSetFormId).not.toHaveBeenCalled();
    });

    it("includes overwrite info when replacing a form ID", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-admin" });
      mockSetFormId.mockResolvedValue({
        ok: true,
        data: { overwritten: true, previousFormId: "form-old" },
      });

      const interaction = mockFormInteraction({ round: 2, form_id: "form-new" });
      await command.execute(interaction);

      const editCall = interaction.editReply.mock.calls[0][0];
      expect(editCall.embeds[0].data.description).toContain("overwritten");
    });

    it("replies with error when setFormId fails", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-admin" });
      mockSetFormId.mockResolvedValue({
        ok: false,
        error: "Cannot skip rounds - next available round is 2",
      });

      const interaction = mockFormInteraction({ round: 5, form_id: "form-abc" });
      await command.execute(interaction);

      const editCall = interaction.editReply.mock.calls[0][0];
      expect(editCall.embeds[0].data.title).toContain("Error");
      expect(mockNotifyAdmin).not.toHaveBeenCalled();
    });

    it("notifies admin channel on form config success", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-admin" });
      mockSetFormId.mockResolvedValue({
        ok: true,
        data: { overwritten: false, previousFormId: null },
      });

      const interaction = mockFormInteraction({ round: 1, form_id: "form-abc" });
      await command.execute(interaction);

      expect(mockNotifyAdmin).toHaveBeenCalledWith(
        "mock-db",
        interaction.guild,
        expect.objectContaining({ data: expect.objectContaining({ title: "Quiz Setup" }) }),
      );
    });
  });

  describe("execute - admin-channel", () => {
    it("sets admin channel when none exists", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });

      const interaction = mockAdminChannelInteraction();
      await command.execute(interaction);

      const replyCall = interaction.reply.mock.calls[0][0];
      expect(replyCall.content).toContain("Set");
      expect(mockSetAdminChannel).toHaveBeenCalledWith("mock-db", "guild-1", "ch-current");
    });

    it("shows change prompt when moving from old channel", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-old" });

      const interaction = mockAdminChannelInteraction();
      await command.execute(interaction);

      const replyCall = interaction.reply.mock.calls[0][0];
      expect(replyCall.content).toContain("Change");
      expect(mockSetAdminChannel).toHaveBeenCalledWith("mock-db", "guild-1", "ch-current");
    });

    it("shows DELETED when old channel no longer exists", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-gone" });

      const interaction = mockAdminChannelInteraction();
      await command.execute(interaction);

      const replyCall = interaction.reply.mock.calls[0][0];
      expect(replyCall.content).toContain("DELETED");
    });

    it("reports already set when channel matches", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-current" });

      const interaction = mockAdminChannelInteraction();
      await command.execute(interaction);

      expect(interaction.reply).toHaveBeenCalledWith(
        expect.objectContaining({
          embeds: [expect.objectContaining({ data: expect.objectContaining({ title: "Already Set" }) })],
          flags: MessageFlags.Ephemeral,
        }),
      );
      expect(mockSetAdminChannel).not.toHaveBeenCalled();
    });

    it("cancels when user declines", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });

      const interaction = mockAdminChannelInteraction({ cancelOrTimeout: "cancel" });
      await command.execute(interaction);

      expect(mockSetAdminChannel).not.toHaveBeenCalled();
    });

    it("handles timeout", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });

      const interaction = mockAdminChannelInteraction({ cancelOrTimeout: "timeout" });
      await command.execute(interaction);

      expect(mockSetAdminChannel).not.toHaveBeenCalled();
      expect(interaction.editReply).toHaveBeenCalledWith(
        expect.objectContaining({ content: "Timed out." }),
      );
    });

    it("notifies old channel when moving", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-old" });

      const interaction = mockAdminChannelInteraction();
      await command.execute(interaction);

      const oldChannelFetch = interaction.guild.channels.fetch.mock.calls;
      const fetchedOld = oldChannelFetch.some((call: string[]) => call[0] === "ch-old");
      expect(fetchedOld).toBe(true);
    });

    it("handles old channel fetch throwing when notifying", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: "ch-throws" });

      const interaction = mockAdminChannelInteraction();
      interaction.guild.channels.fetch = vi.fn(async () => { throw new Error("Unknown channel"); });

      await command.execute(interaction);

      expect(mockSetAdminChannel).toHaveBeenCalledWith("mock-db", "guild-1", "ch-current");
      const replyCall = interaction.reply.mock.calls[0][0];
      expect(replyCall.content).toContain("DELETED");
    });

    it("notifies new channel after setting", async () => {
      mockGetAdminChannel.mockResolvedValue({ ok: true, data: null });

      const interaction = mockAdminChannelInteraction();
      await command.execute(interaction);

      expect(mockNotifyAdmin).toHaveBeenCalled();
    });
  });

  describe("execute - no guild", () => {
    it("rejects when used outside a guild", async () => {
      const interaction = {
        guild: null,
        options: {
          getSubcommand: vi.fn(() => "form"),
          getInteger: vi.fn(() => 1),
          getString: vi.fn(() => "form-abc"),
        },
        reply: vi.fn(),
      } as any;

      await command.execute(interaction);

      expect(interaction.reply).toHaveBeenCalledWith(
        expect.objectContaining({ content: expect.stringContaining("server") }),
      );
      expect(mockSetFormId).not.toHaveBeenCalled();
    });
  });

  describe("autocomplete", () => {
    it("suggests the next round number when no forms exist", async () => {
      mockGetFormIds.mockResolvedValue({ ok: true, data: {} });

      const interaction = mockAutocompleteInteraction("");
      await command.autocomplete!(interaction);

      expect(interaction.respond).toHaveBeenCalledWith([{ name: "Round 1 (next)", value: 1 }]);
    });

    it("suggests existing rounds plus the next available", async () => {
      mockGetFormIds.mockResolvedValue({
        ok: true,
        data: { "1": "form-a", "2": "form-b" },
      });

      const interaction = mockAutocompleteInteraction("");
      await command.autocomplete!(interaction);

      const response = interaction.respond.mock.calls[0][0];
      expect(response).toContainEqual({ name: "Round 1 (overwrite)", value: 1 });
      expect(response).toContainEqual({ name: "Round 2 (overwrite)", value: 2 });
      expect(response).toContainEqual({ name: "Round 3 (next)", value: 3 });
    });

    it("filters suggestions based on typed input", async () => {
      mockGetFormIds.mockResolvedValue({
        ok: true,
        data: { "1": "form-a", "2": "form-b", "3": "form-c" },
      });

      const interaction = mockAutocompleteInteraction("2");
      await command.autocomplete!(interaction);

      const response = interaction.respond.mock.calls[0][0];
      expect(response).toHaveLength(1);
      expect(response[0].value).toBe(2);
    });

    it("returns empty array on getFormIds failure", async () => {
      mockGetFormIds.mockResolvedValue({ ok: false, error: "db error" });

      const interaction = mockAutocompleteInteraction("");
      await command.autocomplete!(interaction);

      expect(interaction.respond).toHaveBeenCalledWith([]);
    });

    it("returns empty array for admin-channel subcommand", async () => {
      const interaction = mockAutocompleteInteraction("", "admin-channel");
      await command.autocomplete!(interaction);

      expect(interaction.respond).toHaveBeenCalledWith([]);
    });
  });
});
