import { describe, it, expect, vi } from "vitest";
import { Collection, MessageFlags } from "discord.js";
import { createInteractionHandler } from "../../src/bot/handler.js";
import type { Command } from "../../src/bot/types.js";

vi.mock("../../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function mockInteraction(commandName: string, replied = false, deferred = false) {
  return {
    isAutocomplete: () => false,
    isChatInputCommand: () => true,
    commandName,
    replied,
    deferred,
    reply: vi.fn(),
    editReply: vi.fn(),
  };
}

describe("createInteractionHandler", () => {
  it("dispatches autocomplete to the command's autocomplete handler", async () => {
    const autocomplete = vi.fn();
    const commands = new Collection<string, Command>();
    commands.set("register", {
      data: { name: "register" } as unknown as Command["data"],
      execute: vi.fn(),
      autocomplete,
    });

    const handler = createInteractionHandler(commands);
    const interaction = {
      isAutocomplete: () => true,
      commandName: "register",
    };

    await handler(interaction as never);

    expect(autocomplete).toHaveBeenCalledWith(interaction);
  });

  it("logs and swallows errors from autocomplete handlers", async () => {
    const commands = new Collection<string, Command>();
    commands.set("register", {
      data: { name: "register" } as unknown as Command["data"],
      execute: vi.fn(),
      autocomplete: vi.fn().mockRejectedValue(new Error("autocomplete boom")),
    });

    const handler = createInteractionHandler(commands);
    const interaction = {
      isAutocomplete: () => true,
      commandName: "register",
    };

    await handler(interaction as never);
  });

  it("silently ignores autocomplete for commands without an autocomplete handler", async () => {
    const commands = new Collection<string, Command>();
    commands.set("ping", {
      data: { name: "ping" } as unknown as Command["data"],
      execute: vi.fn(),
    });

    const handler = createInteractionHandler(commands);
    const interaction = {
      isAutocomplete: () => true,
      commandName: "ping",
    };

    await handler(interaction as never);
  });

  it("executes the matching command", async () => {
    const execute = vi.fn();
    const commands = new Collection<string, Command>();
    commands.set("ping", {
      data: { name: "ping" } as unknown as Command["data"],
      execute,
    });

    const handler = createInteractionHandler(commands);
    const interaction = mockInteraction("ping");

    await handler(interaction as never);

    expect(execute).toHaveBeenCalledWith(interaction);
  });

  it("ignores non-chat-input interactions", async () => {
    const commands = new Collection<string, Command>();
    const handler = createInteractionHandler(commands);

    const interaction = { isAutocomplete: () => false, isChatInputCommand: () => false };
    await handler(interaction as never);
  });

  it("replies with an error if command is not found", async () => {
    const commands = new Collection<string, Command>();
    const handler = createInteractionHandler(commands);

    const interaction = mockInteraction("unknown");
    await handler(interaction as never);

    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("not found"),
        flags: MessageFlags.Ephemeral,
      }),
    );
  });

  it("replies with an error if command throws", async () => {
    const commands = new Collection<string, Command>();
    commands.set("boom", {
      data: { name: "boom" } as unknown as Command["data"],
      execute: () => {
        throw new Error("kaboom");
      },
    });

    const handler = createInteractionHandler(commands);
    const interaction = mockInteraction("boom");

    await handler(interaction as never);

    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("unexpected error"),
        flags: MessageFlags.Ephemeral,
      }),
    );
  });

  it("uses editReply if interaction was already deferred", async () => {
    const commands = new Collection<string, Command>();
    commands.set("boom", {
      data: { name: "boom" } as unknown as Command["data"],
      execute: () => {
        throw new Error("kaboom");
      },
    });

    const handler = createInteractionHandler(commands);
    const interaction = mockInteraction("boom", false, true);

    await handler(interaction as never);

    expect(interaction.editReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining("unexpected error") }),
    );
  });

  it("swallows the error if the error reply itself throws (e.g. expired interaction token)", async () => {
    const { logger } = await import("../../src/utils/logger.js");
    const commands = new Collection<string, Command>();
    commands.set("slow", {
      data: { name: "slow" } as unknown as Command["data"],
      execute: () => {
        throw new Error("command failed");
      },
    });

    const handler = createInteractionHandler(commands);
    const interaction = mockInteraction("slow", false, true);
    interaction.editReply.mockRejectedValue(new Error("Unknown interaction"));

    await handler(interaction as never);

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ component: "handler" }),
      expect.stringContaining("Failed to send error response"),
    );
  });
});
