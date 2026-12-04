import { describe, it, expect, vi, beforeEach } from "vitest";
import { sendRound } from "../../src/services/send-round.js";
import type { RoundData } from "../../src/integrations/firestore/rounds.js";
import type { Team } from "../../src/integrations/firestore/teams.js";

const mockGetRound = vi.fn();
const mockGetAliases = vi.fn();
const mockListTeams = vi.fn();
const mockPublishRound = vi.fn();

vi.mock("../../src/integrations/firestore/rounds.js", () => ({
  getRound: (...args: unknown[]) => mockGetRound(...args),
  publishRound: (...args: unknown[]) => mockPublishRound(...args),
}));

vi.mock("../../src/integrations/firestore/aliases.js", () => ({
  getAliases: (...args: unknown[]) => mockGetAliases(...args),
}));

vi.mock("../../src/integrations/firestore/teams.js", () => ({
  listTeams: (...args: unknown[]) => mockListTeams(...args),
}));

const roundData: RoundData = {
  roundNumber: 1,
  formId: "form-abc",
  responses: {
    "The Foxes": { answers: [{ answer: "Paris", score: 2, correct: true }], score: 2 },
    "Quiz Masters": { answers: [{ answer: "Nope", score: 0, correct: false }], score: 0 },
  },
  fetchedAt: "2026-06-06T19:00:00Z",
  publishedAt: null,
  deliveredTo: [],
  history: [],
};

const teams: Team[] = [
  {
    name: "The Foxes",
    captain: "user-1",
    members: ["user-1", "user-2"],
    roleId: "role-1",
    textChannelId: "channel-1",
    voiceChannelId: "voice-1",
    color: 0xff0000,
  },
  {
    name: "Quiz Masters",
    captain: "user-3",
    members: ["user-3", "user-4"],
    roleId: "role-2",
    textChannelId: "channel-2",
    voiceChannelId: "voice-2",
    color: 0x00ff00,
  },
];

function mockGuild(channels: Record<string, { send: ReturnType<typeof vi.fn> } | null>) {
  return {
    channels: {
      fetch: vi.fn(async (id: string) => {
        const ch = channels[id];
        if (ch === null) throw new Error("Unknown Channel");
        if (ch === undefined) throw new Error("Unknown Channel");
        return ch;
      }),
    },
  } as any;
}

describe("sendRound", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends embeds to each team channel and marks round published", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const ch2 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1, "channel-2": ch2 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(2);
      expect(result.data.failures).toHaveLength(0);
    }
    expect(ch1.send).toHaveBeenCalled();
    expect(ch2.send).toHaveBeenCalled();
    expect(mockPublishRound).toHaveBeenCalled();
  });

  it("resolves team names through aliases", async () => {
    const aliasedRound: RoundData = {
      ...roundData,
      responses: {
        "teh foxes": { answers: [{ answer: "Paris", score: 2, correct: true }], score: 2 },
      },
    };

    mockGetRound.mockResolvedValue({ ok: true, data: aliasedRound });
    mockGetAliases.mockResolvedValue({ ok: true, data: { "teh foxes": "The Foxes" } });
    mockListTeams.mockResolvedValue({ ok: true, data: [teams[0]] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toContainEqual(
        expect.objectContaining({ teamName: "The Foxes" }),
      );
    }
    expect(ch1.send).toHaveBeenCalled();
  });

  it("reports failure with reason when channel does not exist", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1, "channel-2": null });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
      expect(result.data.failures).toHaveLength(1);
      expect(result.data.failures[0].teamName).toBe("Quiz Masters");
      expect(result.data.failures[0].reason).toContain("channel");
    }
  });

  it("resolves alias to team when alias target is lowercase but team name has mixed case", async () => {
    const mixedCaseTeam: Team = {
      name: "Quiz & Chill",
      captain: "user-5",
      members: ["user-5", "user-6"],
      roleId: "role-5",
      textChannelId: "channel-5",
      voiceChannelId: "voice-5",
      color: 0x0000ff,
    };

    const aliasedRound: RoundData = {
      ...roundData,
      responses: {
        "quiz-chill": { answers: [{ answer: "Paris", score: 2, correct: true }], score: 2 },
      },
    };

    mockGetRound.mockResolvedValue({ ok: true, data: aliasedRound });
    mockGetAliases.mockResolvedValue({ ok: true, data: { "quiz-chill": "quiz & chill" } });
    mockListTeams.mockResolvedValue({ ok: true, data: [mixedCaseTeam] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch5 = { send: vi.fn() };
    const guild = mockGuild({ "channel-5": ch5 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
      expect(result.data.successes[0].teamName).toBe("Quiz & Chill");
      expect(result.data.failures).toHaveLength(0);
    }
    expect(ch5.send).toHaveBeenCalled();
  });

  it("reports failure when team not found in registered teams", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: [teams[0]] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
      expect(result.data.failures).toHaveLength(1);
      expect(result.data.failures[0].teamName).toBe("Quiz Masters");
      expect(result.data.failures[0].reason).toContain("not registered");
    }
  });

  it("still marks published when some sends succeed", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1, "channel-2": null });

    await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(mockPublishRound).toHaveBeenCalled();
  });

  it("does not mark published when all sends fail", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: [] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const guild = mockGuild({});

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(0);
    }
    expect(mockPublishRound).not.toHaveBeenCalled();
  });

  it("reports failure when channel.send() throws", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn().mockRejectedValue(new Error("Cannot send messages")) };
    const ch2 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1, "channel-2": ch2 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
      expect(result.data.failures).toHaveLength(1);
      expect(result.data.failures[0].reason).toContain("Failed to send to channel");
    }
  });

  it("reports failure when channel exists but has no send method", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const noSendChannel = { name: "voice-channel" };
    const guild = {
      channels: {
        fetch: vi.fn(async (id: string) => {
          if (id === "channel-1") return ch1;
          if (id === "channel-2") return noSendChannel;
          return null;
        }),
      },
    } as any;

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
      expect(result.data.failures).toHaveLength(1);
      expect(result.data.failures[0].reason).toContain("Text channel no longer exists");
    }
  });

  it("reports failure when channel fetch returns null", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = {
      channels: {
        fetch: vi.fn(async (id: string) => {
          if (id === "channel-1") return ch1;
          return null;
        }),
      },
    } as any;

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.failures).toHaveLength(1);
      expect(result.data.failures[0].reason).toContain("Text channel no longer exists");
    }
  });

  it("uses singular pt for score of 1 and shows incorrect icon", async () => {
    const singularRound: RoundData = {
      ...roundData,
      responses: {
        "The Foxes": { answers: [{ answer: "Nope", score: 1, correct: false }], score: 1 },
      },
    };

    mockGetRound.mockResolvedValue({ ok: true, data: singularRound });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: [teams[0]] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1 });

    await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    const embed = ch1.send.mock.calls[0][0].embeds[0];
    const desc = embed.data.description;
    expect(desc).toContain("1pt)");
    expect(desc).not.toContain("pts");
    expect(desc).toContain("❌");
  });

  it("falls back to default color when team color is invalid", async () => {
    const badColorTeam: Team[] = [
      { ...teams[0], color: 0 },
    ];

    mockGetRound.mockResolvedValue({
      ok: true,
      data: {
        ...roundData,
        responses: {
          "The Foxes": { answers: [{ answer: "Paris", score: 2, correct: true }], score: 2 },
        },
      },
    });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: badColorTeam });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
    }
  });

  it("proceeds without aliases when getAliases fails", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: false, error: "Alias collection missing" });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const ch2 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1, "channel-2": ch2 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(2);
    }
  });

  it("returns error when listTeams fails", async () => {
    mockGetRound.mockResolvedValue({ ok: true, data: roundData });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: false, error: "Firestore unavailable" });

    const guild = mockGuild({});

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("Firestore unavailable");
    }
  });

  it("reports Unknown error when channel.send throws a non-Error", async () => {
    mockGetRound.mockResolvedValue({
      ok: true,
      data: {
        ...roundData,
        responses: {
          "The Foxes": { answers: [{ answer: "Paris", score: 2, correct: true }], score: 2 },
        },
      },
    });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: [teams[0]] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn().mockRejectedValue("string-error") };
    const guild = mockGuild({ "channel-1": ch1 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.failures[0].reason).toContain("Unknown error");
    }
  });

  it("reports registered teams that did not submit", async () => {
    const oneTeamRound: RoundData = {
      ...roundData,
      responses: {
        "The Foxes": { answers: [{ answer: "Paris", score: 2, correct: true }], score: 2 },
      },
    };

    mockGetRound.mockResolvedValue({ ok: true, data: oneTeamRound });
    mockGetAliases.mockResolvedValue({ ok: true, data: {} });
    mockListTeams.mockResolvedValue({ ok: true, data: teams });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const ch1 = { send: vi.fn() };
    const guild = mockGuild({ "channel-1": ch1 });

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 1,
      guild,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.successes).toHaveLength(1);
      expect(result.data.missingTeams).toHaveLength(1);
      expect(result.data.missingTeams[0].teamName).toBe("Quiz Masters");
    }
  });

  it("skips already-delivered teams on resend, only sending to newly-corrected alias", async () => {
    const teamA: Team = {
      name: "team-a",
      captain: "user-1",
      members: ["user-1"],
      roleId: "role-a",
      textChannelId: "channel-a",
      voiceChannelId: "voice-a",
      color: 0xff0000,
    };
    const teamB: Team = {
      name: "team-b",
      captain: "user-2",
      members: ["user-2"],
      roleId: "role-b",
      textChannelId: "channel-b",
      voiceChannelId: "voice-b",
      color: 0x00ff00,
    };

    const responses = {
      "Team A": { answers: [{ answer: "Paris", score: 2, correct: true as const }], score: 2 },
      "Team B": { answers: [{ answer: "London", score: 0, correct: false as const }], score: 0 },
    };

    // First send: team-a has alias "Team A", team-b has no alias for "Team B"
    mockGetRound.mockResolvedValue({
      ok: true,
      data: { roundNumber: 1, formId: "f1", responses, fetchedAt: "2026-06-06T19:00:00Z", publishedAt: null, deliveredTo: [], history: [] },
    });
    mockGetAliases.mockResolvedValue({ ok: true, data: { "Team A": "team-a" } });
    mockListTeams.mockResolvedValue({ ok: true, data: [teamA, teamB] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const chA = { send: vi.fn() };
    const chB = { send: vi.fn() };
    const guild = mockGuild({ "channel-a": chA, "channel-b": chB });

    const firstResult = await sendRound({
      db: "mock-db" as any, guildId: "g1", quizDate: "2026-06-06", roundNumber: 1, guild,
    });

    expect(firstResult.ok).toBe(true);
    if (!firstResult.ok) return;
    expect(firstResult.data.successes).toEqual([expect.objectContaining({ teamName: "team-a" })]);
    expect(firstResult.data.failures).toEqual([expect.objectContaining({ teamName: "Team B" })]);
    expect(chA.send).toHaveBeenCalledTimes(1);
    expect(chB.send).not.toHaveBeenCalled();

    // Second send: round is now published with team-a delivered, alias corrected for team-b
    vi.clearAllMocks();
    mockGetRound.mockResolvedValue({
      ok: true,
      data: { roundNumber: 1, formId: "f1", responses, fetchedAt: "2026-06-06T19:00:00Z", publishedAt: "2026-06-06T19:01:00Z", deliveredTo: ["team-a"], history: [] },
    });
    mockGetAliases.mockResolvedValue({ ok: true, data: { "Team A": "team-a", "Team B": "team-b" } });
    mockListTeams.mockResolvedValue({ ok: true, data: [teamA, teamB] });
    mockPublishRound.mockResolvedValue({ ok: true, data: undefined });

    const secondResult = await sendRound({
      db: "mock-db" as any, guildId: "g1", quizDate: "2026-06-06", roundNumber: 1, guild,
    });

    expect(secondResult.ok).toBe(true);
    if (!secondResult.ok) return;
    expect(secondResult.data.successes).toEqual([expect.objectContaining({ teamName: "team-b" })]);
    expect(secondResult.data.skipped).toEqual([expect.objectContaining({ teamName: "team-a" })]);
    expect(secondResult.data.failures).toHaveLength(0);
    expect(chA.send).not.toHaveBeenCalled();
    expect(chB.send).toHaveBeenCalledTimes(1);
  });

  it("returns error when round not found", async () => {
    mockGetRound.mockResolvedValue({ ok: false, error: "Round 5 not found" });

    const guild = mockGuild({});

    const result = await sendRound({
      db: "mock-db" as any,
      guildId: "guild-1",
      quizDate: "2026-06-06",
      roundNumber: 5,
      guild,
    });

    expect(result.ok).toBe(false);
  });
});
