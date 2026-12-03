import { describe, it, expect, vi, beforeEach } from "vitest";
import { deleteTeamByRole, type DeleteTeamContext } from "../../src/services/delete-team.js";
import type { Team } from "../../src/integrations/firestore/teams.js";

vi.mock("../../src/integrations/firestore/teams.js", () => ({
  deleteTeam: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
}));

vi.mock("../../src/integrations/firestore/members.js", () => ({
  deleteTeamMembers: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
}));

vi.mock("../../src/integrations/firestore/aliases.js", () => ({
  deleteAliasesForTeam: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));

vi.mock("../../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

const TEAM: Team = {
  name: "Wizards",
  captain: "m1",
  members: ["m1", "m2"],
  roleId: "team-role-id",
  textChannelId: "text-ch-id",
  voiceChannelId: "voice-ch-id",
  color: 0xff0000,
};

function mockGuild() {
  const teamsRole = { id: "teams-role-id", name: "Teams" };
  const captainRole = { id: "captain-role-id", name: "Team Captain" };

  const member1Roles = [
    { id: "team-role-id", name: "Team: Wizards" },
    { id: "captain-role-id", name: "Team Captain" },
  ];
  const member1 = {
    id: "m1",
    roles: {
      cache: {
        has: (id: string) => member1Roles.some((r) => r.id === id),
        some: (fn: (r: any) => boolean) => member1Roles.some(fn),
      },
      remove: vi.fn().mockResolvedValue(undefined),
    },
  };
  const member2Roles = [{ id: "team-role-id", name: "Team: Wizards" }];
  const member2 = {
    id: "m2",
    roles: {
      cache: {
        has: (id: string) => member2Roles.some((r) => r.id === id),
        some: (fn: (r: any) => boolean) => member2Roles.some(fn),
      },
      remove: vi.fn().mockResolvedValue(undefined),
    },
  };

  const membersCollection = new Map([
    ["m1", member1],
    ["m2", member2],
  ]);
  const filteredMembers = {
    map: vi.fn((fn: (m: any) => any) => [...membersCollection.values()].map(fn)),
    filter: vi.fn((fn: (m: any) => boolean) => [...membersCollection.values()].filter(fn)),
    size: 2,
    [Symbol.iterator]: function* () {
      yield* membersCollection.values();
    },
  };

  const textChannel = {
    id: "text-ch-id",
    name: "wizards",
    delete: vi.fn().mockResolvedValue(undefined),
  };
  const voiceChannel = {
    id: "voice-ch-id",
    name: "Wizards",
    delete: vi.fn().mockResolvedValue(undefined),
  };

  const channelMap = new Map<string, object>([
    ["text-ch-id", textChannel],
    ["voice-ch-id", voiceChannel],
  ]);

  return {
    guild: {
      id: "guild-1",
      roles: {
        cache: {
          find: vi.fn((fn: (r: any) => boolean) => [teamsRole, captainRole].find(fn)),
        },
      },
      members: {
        cache: {
          filter: vi.fn(() => filteredMembers),
        },
      },
      channels: {
        cache: {
          get: vi.fn((id: string) => channelMap.get(id)),
        },
      },
    },
    textChannel,
    voiceChannel,
    member1,
    member2,
  };
}

describe("deleteTeamByRole", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes the team role", async () => {
    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    expect(teamRole.delete).toHaveBeenCalled();
  });

  it("deletes text and voice channels by stored ID", async () => {
    const { guild, textChannel, voiceChannel } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(guild.channels.cache.get).toHaveBeenCalledWith("text-ch-id");
    expect(guild.channels.cache.get).toHaveBeenCalledWith("voice-ch-id");
    expect(textChannel.delete).toHaveBeenCalled();
    expect(voiceChannel.delete).toHaveBeenCalled();
  });

  it("removes roles from all team members", async () => {
    const { guild, member1, member2 } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(member1.roles.remove).toHaveBeenCalled();
    expect(member2.roles.remove).toHaveBeenCalled();
  });

  it("cleans up Firestore data", async () => {
    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };
    const { deleteTeam } = await import("../../src/integrations/firestore/teams.js");
    const { deleteTeamMembers } = await import("../../src/integrations/firestore/members.js");
    const { deleteAliasesForTeam } = await import("../../src/integrations/firestore/aliases.js");

    await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(deleteTeam).toHaveBeenCalledWith({}, "guild-1", "2026-08-07", "Wizards");
    expect(deleteTeamMembers).toHaveBeenCalled();
    expect(deleteAliasesForTeam).toHaveBeenCalledWith({}, "guild-1", "2026-08-07", "Wizards");
  });

  it("returns result with deletion summary", async () => {
    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.deletedRole).toBe("Team: Wizards");
      expect(result.data.deletedChannels).toHaveLength(2);
      expect(result.data.removedMemberCount).toBe(2);
    }
  });

  it("gracefully handles already-deleted channels", async () => {
    const { guild } = mockGuild();
    guild.channels.cache.get = vi.fn(() => undefined);
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.deletedChannels).toHaveLength(0);
    }
  });

  it("returns err on failure", async () => {
    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockRejectedValue(new Error("No perms")),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(false);
  });

  it("skips Teams and Captain role removal when those roles do not exist", async () => {
    const { guild, member1 } = mockGuild();
    guild.roles.cache.find = vi.fn(() => undefined);
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    const removeCalls1 = member1.roles.remove.mock.calls.map((c: any[]) => c[0]);
    expect(removeCalls1).not.toContainEqual(expect.objectContaining({ name: "Teams" }));
    expect(removeCalls1).not.toContainEqual(expect.objectContaining({ name: "Team Captain" }));
  });

  it("skips Teams role removal for member on another team", async () => {
    const teamsRole = { id: "teams-role-id", name: "Teams" };
    const captainRole = { id: "captain-role-id", name: "Team Captain" };

    const multiTeamMemberRoles = [
      { id: "team-role-id", name: "Team: Wizards" },
      { id: "other-team-role-id", name: "Team: Dragons" },
    ];
    const multiTeamMember = {
      id: "m1",
      roles: {
        cache: {
          has: (id: string) => multiTeamMemberRoles.some((r) => r.id === id),
          some: (fn: (r: any) => boolean) => multiTeamMemberRoles.some(fn),
        },
        remove: vi.fn().mockResolvedValue(undefined),
      },
    };
    const singleTeamMemberRoles = [{ id: "team-role-id", name: "Team: Wizards" }];
    const singleTeamMember = {
      id: "m2",
      roles: {
        cache: {
          has: (id: string) => singleTeamMemberRoles.some((r) => r.id === id),
          some: (fn: (r: any) => boolean) => singleTeamMemberRoles.some(fn),
        },
        remove: vi.fn().mockResolvedValue(undefined),
      },
    };

    const membersCollection = new Map([
      ["m1", multiTeamMember],
      ["m2", singleTeamMember],
    ]);
    const filteredMembers = {
      map: vi.fn((fn: (m: any) => any) => [...membersCollection.values()].map(fn)),
      filter: vi.fn((fn: (m: any) => boolean) => [...membersCollection.values()].filter(fn)),
      size: 2,
      [Symbol.iterator]: function* () {
        yield* membersCollection.values();
      },
    };

    const guild = {
      id: "guild-1",
      roles: {
        cache: {
          find: vi.fn((fn: (r: any) => boolean) => [teamsRole, captainRole].find(fn)),
        },
      },
      members: { cache: { filter: vi.fn(() => filteredMembers) } },
      channels: { cache: { get: vi.fn(() => undefined) } },
    };

    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    await deleteTeamByRole(ctx, teamRole as any, TEAM);

    // multi-team member should NOT have Teams role removed
    const m1TeamsRoleCalls = multiTeamMember.roles.remove.mock.calls.filter(
      (call: any[]) => call[0]?.name === "Teams",
    );
    expect(m1TeamsRoleCalls).toHaveLength(0);

    // single-team member SHOULD have Teams role removed
    const m2TeamsRoleCalls = singleTeamMember.roles.remove.mock.calls.filter(
      (call: any[]) => call[0]?.name === "Teams",
    );
    expect(m2TeamsRoleCalls).toHaveLength(1);
  });

  it("returns 'Failed to delete team' when a non-Error is thrown", async () => {
    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockRejectedValue("string error"),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("Failed to delete team");
    }
  });

  it("surfaces deleteTeamMembers error in firestoreErrors", async () => {
    const { deleteTeamMembers } = await import("../../src/integrations/firestore/members.js");
    vi.mocked(deleteTeamMembers).mockResolvedValueOnce({ ok: false, error: "Quiz has ended" });

    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.firestoreErrors).toContain("Failed to delete members: Quiz has ended");
    }
  });

  it("surfaces deleteAliasesForTeam error in firestoreErrors", async () => {
    const { deleteAliasesForTeam } = await import("../../src/integrations/firestore/aliases.js");
    vi.mocked(deleteAliasesForTeam).mockResolvedValueOnce({ ok: false, error: "Quiz has ended" });

    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.firestoreErrors).toContain("Failed to delete aliases: Quiz has ended");
    }
  });

  it("surfaces deleteTeam error in firestoreErrors", async () => {
    const { deleteTeam } = await import("../../src/integrations/firestore/teams.js");
    vi.mocked(deleteTeam).mockResolvedValueOnce({ ok: false, error: 'Team "Wizards" not found' });

    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.firestoreErrors).toContain('Failed to delete team doc: Team "Wizards" not found');
    }
  });

  it("collects multiple Firestore errors", async () => {
    const { deleteTeamMembers } = await import("../../src/integrations/firestore/members.js");
    const { deleteAliasesForTeam } = await import("../../src/integrations/firestore/aliases.js");
    const { deleteTeam } = await import("../../src/integrations/firestore/teams.js");
    vi.mocked(deleteTeamMembers).mockResolvedValueOnce({ ok: false, error: "Quiz has ended" });
    vi.mocked(deleteAliasesForTeam).mockResolvedValueOnce({ ok: false, error: "Quiz has ended" });
    vi.mocked(deleteTeam).mockResolvedValueOnce({ ok: false, error: "Quiz has ended" });

    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.firestoreErrors).toHaveLength(3);
    }
  });

  it("returns empty firestoreErrors when all Firestore calls succeed", async () => {
    const { guild } = mockGuild();
    const teamRole = {
      id: "team-role-id",
      name: "Team: Wizards",
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const ctx: DeleteTeamContext = { guild: guild as any, db: {} as any, quizDate: "2026-08-07" };

    const result = await deleteTeamByRole(ctx, teamRole as any, TEAM);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.firestoreErrors).toEqual([]);
    }
  });
});
