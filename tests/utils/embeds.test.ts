import { describe, it, expect } from "vitest";
import { successEmbed, errorEmbed, confirmEmbed, getMedalUrl, EMBED_IMAGES } from "../../src/utils/embeds.js";

describe("embeds", () => {
  describe("successEmbed", () => {
    it("creates an embed with green color and the given title/description", () => {
      const embed = successEmbed("Done", "It worked.");

      expect(embed.data.title).toBe("Done");
      expect(embed.data.description).toBe("It worked.");
      expect(embed.data.color).toBe(0x2ecc71);
    });
  });

  describe("errorEmbed", () => {
    it("creates an embed with red color and the given title/description", () => {
      const embed = errorEmbed("Oops", "Something broke.");

      expect(embed.data.title).toBe("Oops");
      expect(embed.data.description).toBe("Something broke.");
      expect(embed.data.color).toBe(0xe74c3c);
    });
  });

  describe("confirmEmbed", () => {
    it("creates an embed with amber color and the given title/description", () => {
      const embed = confirmEmbed("Are you sure?", "This will delete everything.");

      expect(embed.data.title).toBe("Are you sure?");
      expect(embed.data.description).toBe("This will delete everything.");
      expect(embed.data.color).toBe(0xf39c12);
    });
  });

  describe("getMedalUrl", () => {
    it("returns poop medal when totalQuestions is 0", () => {
      expect(getMedalUrl(0, 0)).toBe(EMBED_IMAGES.medalPoop);
    });

    it("returns top medal for 100%", () => {
      expect(getMedalUrl(10, 10)).toBe(EMBED_IMAGES.medalTop);
    });

    it("returns first medal for 75-99%", () => {
      expect(getMedalUrl(8, 10)).toBe(EMBED_IMAGES.medalFirst);
    });

    it("returns second medal for 50-74%", () => {
      expect(getMedalUrl(5, 10)).toBe(EMBED_IMAGES.medalSecond);
    });

    it("returns third medal for 25-49%", () => {
      expect(getMedalUrl(3, 10)).toBe(EMBED_IMAGES.medalThird);
    });

    it("returns poop medal for under 25%", () => {
      expect(getMedalUrl(1, 10)).toBe(EMBED_IMAGES.medalPoop);
    });
  });
});
