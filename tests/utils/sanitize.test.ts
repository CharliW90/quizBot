import { describe, it, expect } from "vitest";
import { sanitizeForFirestore } from "../../src/utils/sanitize.js";

describe("sanitizeForFirestore", () => {
  it("lowercases the input", () => {
    expect(sanitizeForFirestore("BIG TEAM")).toBe("big team");
  });

  it("replaces / with _", () => {
    expect(sanitizeForFirestore("AC/DC")).toBe("ac_dc");
  });

  it("replaces multiple slashes", () => {
    expect(sanitizeForFirestore("A/B/C")).toBe("a_b_c");
  });

  it("returns unchanged for simple names", () => {
    expect(sanitizeForFirestore("quiz wizards")).toBe("quiz wizards");
  });

  it("handles empty string", () => {
    expect(sanitizeForFirestore("")).toBe("");
  });
});
