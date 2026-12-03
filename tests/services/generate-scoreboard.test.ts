import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateScoreboard } from "../../src/services/generate-scoreboard.js";

const mockListRounds = vi.fn();
const mockGetAliases = vi.fn();
const mockAddScoreboard = vi.fn();
const mockGetScoreboard = vi.fn();
const mockGetQuiz = vi.fn();
const mockGetQuizDate = vi.fn();

vi.mock("../../src/integrations/firestore/rounds.js", () => ({
  listRounds: (...args: unknown[]) => mockListRounds(...args),
}));

vi.mock("../../src/integrations/firestore/aliases.js", () => ({
  getAliases: (...args: unknown[]) => mockGetAliases(...args),
}));

vi.mock("../../src/integrations/firestore/scoreboard.js", () => ({
  addScoreboard: (...args: unknown[]) => mockAddScoreboard(...args),
  getScoreboard: (...args: unknown[]) => mockGetScoreboard(...args),
}));

vi.mock("../../src/integrations/firestore/quiz.js", () => ({
  getQuiz: (...args: unknown[]) => mockGetQuiz(...args),
}));

vi.mock("../../src/utils/quiz-date.js", () => ({
  getQuizDate: (...args: unknown[]) => mockGetQuizDate(...args),
}));

describe("generateScoreboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("early exit", () => {
    it("returns error when quiz does not exist", async () => {
      mockGetQuiz.mockResolvedValue({ ok: false, error: "Quiz for 2026-03-12 not found" });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-03-12",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("not found");
      }
      expect(mockListRounds).not.toHaveBeenCalled();
      expect(mockGetScoreboard).not.toHaveBeenCalled();
      expect(mockAddScoreboard).not.toHaveBeenCalled();
    });
  });

  describe("historic path (not today)", () => {
    beforeEach(() => {
      mockGetQuizDate.mockReturnValue("2026-12-03");
    });

    it("reads saved scoreboard from Firestore for a past active quiz", async () => {
      mockGetQuiz.mockResolvedValue({ ok: true, data: { status: "active" } });
      mockGetScoreboard.mockResolvedValue({
        ok: true,
        data: {
          "The Foxes": { rounds: [8, 5], total: 13 },
          "Quiz Masters": { rounds: [6, 9], total: 15 },
        },
      });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.scoreboard["The Foxes"].total).toBe(13);
        expect(result.data.scoreboard["Quiz Masters"].total).toBe(15);
        expect(result.data.savedToFirestore).toBe(false);
      }
      expect(mockGetScoreboard).toHaveBeenCalledWith("mock-db", "guild-1", "2026-06-06");
      expect(mockListRounds).not.toHaveBeenCalled();
      expect(mockAddScoreboard).not.toHaveBeenCalled();
    });

    it("reads saved scoreboard from Firestore for a past ended quiz", async () => {
      mockGetQuiz.mockResolvedValue({ ok: true, data: { status: "ended" } });
      mockGetScoreboard.mockResolvedValue({
        ok: true,
        data: {
          "The Foxes": { rounds: [10], total: 10 },
        },
      });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.scoreboard["The Foxes"].total).toBe(10);
        expect(result.data.savedToFirestore).toBe(false);
      }
      expect(mockListRounds).not.toHaveBeenCalled();
      expect(mockAddScoreboard).not.toHaveBeenCalled();
    });

    it("returns error when past quiz has no saved scoreboard", async () => {
      mockGetQuiz.mockResolvedValue({ ok: true, data: { status: "active" } });
      mockGetScoreboard.mockResolvedValue({ ok: true, data: null });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("scoreboard");
      }
    });
  });

  describe("today path", () => {
    beforeEach(() => {
      mockGetQuizDate.mockReturnValue("2026-06-06");
      mockGetQuiz.mockResolvedValue({ ok: true, data: { status: "active" } });
    });

    it("generates and saves scoreboard for today's active quiz", async () => {
      mockListRounds.mockResolvedValue({
        ok: true,
        data: [
          {
            roundNumber: 1,
            responses: {
              "The Foxes": { answers: [], score: 10 },
            },
          },
        ],
      });
      mockGetAliases.mockResolvedValue({ ok: true, data: {} });
      mockAddScoreboard.mockResolvedValue({ ok: true, data: undefined });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.savedToFirestore).toBe(true);
      }
      expect(mockAddScoreboard).toHaveBeenCalledWith(
        "mock-db",
        "guild-1",
        "2026-06-06",
        expect.objectContaining({
          "The Foxes": { rounds: [10], total: 10 },
        }),
      );
    });

    it("skips Firestore save when today's quiz is ended", async () => {
      mockGetQuiz.mockResolvedValue({ ok: true, data: { status: "ended" } });
      mockListRounds.mockResolvedValue({
        ok: true,
        data: [
          {
            roundNumber: 1,
            responses: {
              "The Foxes": { answers: [], score: 10 },
            },
          },
        ],
      });
      mockGetAliases.mockResolvedValue({ ok: true, data: {} });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.savedToFirestore).toBe(false);
      }
      expect(mockAddScoreboard).not.toHaveBeenCalled();
    });

    it("aggregates scores from multiple rounds", async () => {
      mockListRounds.mockResolvedValue({
        ok: true,
        data: [
          {
            roundNumber: 1,
            responses: {
              "The Foxes": { answers: [], score: 8 },
              "Quiz Masters": { answers: [], score: 6 },
            },
          },
          {
            roundNumber: 2,
            responses: {
              "The Foxes": { answers: [], score: 5 },
              "Quiz Masters": { answers: [], score: 9 },
            },
          },
        ],
      });
      mockGetAliases.mockResolvedValue({ ok: true, data: {} });
      mockAddScoreboard.mockResolvedValue({ ok: true, data: undefined });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.scoreboard["Quiz Masters"].total).toBe(15);
        expect(result.data.scoreboard["Quiz Masters"].rounds).toEqual([6, 9]);
        expect(result.data.scoreboard["The Foxes"].total).toBe(13);
        expect(result.data.scoreboard["The Foxes"].rounds).toEqual([8, 5]);
      }
    });

    it("resolves aliases so aliased teams are merged", async () => {
      mockListRounds.mockResolvedValue({
        ok: true,
        data: [
          {
            roundNumber: 1,
            responses: {
              "teh foxes": { answers: [], score: 8 },
            },
          },
          {
            roundNumber: 2,
            responses: {
              "The Foxes": { answers: [], score: 5 },
            },
          },
        ],
      });
      mockGetAliases.mockResolvedValue({ ok: true, data: { "teh foxes": "The Foxes" } });
      mockAddScoreboard.mockResolvedValue({ ok: true, data: undefined });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.scoreboard["The Foxes"].total).toBe(13);
        expect(result.data.scoreboard["The Foxes"].rounds).toEqual([8, 5]);
        expect(result.data.scoreboard["teh foxes"]).toBeUndefined();
      }
    });

    it("returns error when no rounds exist", async () => {
      mockListRounds.mockResolvedValue({ ok: true, data: [] });
      mockGetAliases.mockResolvedValue({ ok: true, data: {} });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("No rounds");
      }
    });

    it("returns error when listRounds fails", async () => {
      mockListRounds.mockResolvedValue({ ok: false, error: "db error" });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(false);
    });

    it("falls back to empty aliases when getAliases fails", async () => {
      mockListRounds.mockResolvedValue({
        ok: true,
        data: [
          {
            roundNumber: 1,
            responses: {
              "The Foxes": { answers: [], score: 10 },
            },
          },
        ],
      });
      mockGetAliases.mockResolvedValue({ ok: false, error: "db error" });
      mockAddScoreboard.mockResolvedValue({ ok: true, data: undefined });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.scoreboard["The Foxes"].total).toBe(10);
      }
    });

    it("fills 0 for rounds a team missed", async () => {
      mockListRounds.mockResolvedValue({
        ok: true,
        data: [
          {
            roundNumber: 1,
            responses: {
              "The Foxes": { answers: [], score: 8 },
              "Quiz Masters": { answers: [], score: 6 },
            },
          },
          {
            roundNumber: 2,
            responses: {
              "The Foxes": { answers: [], score: 5 },
            },
          },
        ],
      });
      mockGetAliases.mockResolvedValue({ ok: true, data: {} });
      mockAddScoreboard.mockResolvedValue({ ok: true, data: undefined });

      const result = await generateScoreboard({
        db: "mock-db" as any,
        guildId: "guild-1",
        quizDate: "2026-06-06",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.scoreboard["Quiz Masters"].rounds).toEqual([6, 0]);
        expect(result.data.scoreboard["Quiz Masters"].total).toBe(6);
      }
    });
  });
});
