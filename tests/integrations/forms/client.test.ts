import { describe, it, expect, vi, beforeEach } from "vitest";
import { google } from "googleapis";

const mockGet = vi.fn();
const mockList = vi.fn();

vi.mock("googleapis", () => ({
  google: {
    auth: {
      GoogleAuth: vi.fn(function () {
        return { getClient: vi.fn() };
      }),
    },
    forms: vi.fn(() => ({
      forms: {
        get: mockGet,
        responses: { list: mockList },
      },
    })),
  },
}));

vi.mock("../../../src/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("../../../src/utils/result", () => ({
  ok: (data: unknown) => ({ ok: true, data }),
  err: (error: unknown) => ({ ok: false, error }),
}));

describe("createFormsClient", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("creates a Google Auth instance with forms scopes", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    createFormsClient();

    expect(google.auth.GoogleAuth).toHaveBeenCalledWith({
      scopes: [
        "https://www.googleapis.com/auth/forms.body.readonly",
        "https://www.googleapis.com/auth/forms.responses.readonly",
      ],
    });
  });

  it("exposes getForm, isFormClosed, and listResponses methods", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    expect(client.getForm).toBeInstanceOf(Function);
    expect(client.isFormClosed).toBeInstanceOf(Function);
    expect(client.listResponses).toBeInstanceOf(Function);
  });

  it("getForm calls forms.get with the formId", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const formsApi = google.forms({ version: "v1" });
    vi.mocked(formsApi.forms.get).mockResolvedValue({ data: { formId: "abc" } } as never);

    const result = await client.getForm("abc");

    expect(formsApi.forms.get).toHaveBeenCalledWith({ formId: "abc" });
    expect(result).toEqual({ formId: "abc" });
  });

  it("isFormClosed returns true when form is not accepting responses", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const form = {
      formId: "abc",
      publishSettings: { publishState: { isAcceptingResponses: false } },
    };
    expect(client.isFormClosed(form as any)).toBe(true);
  });

  it("isFormClosed returns false when form is accepting responses", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const form = {
      formId: "abc",
      publishSettings: { publishState: { isAcceptingResponses: true } },
    };
    expect(client.isFormClosed(form as any)).toBe(false);
  });

  it("isFormClosed returns false when publishSettings is absent", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const form = { formId: "abc" };
    expect(client.isFormClosed(form as any)).toBe(false);
  });

  it("isFormClosed returns false when publishState is absent", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const form = {
      formId: "abc",
      publishSettings: {},
    };
    expect(client.isFormClosed(form as any)).toBe(false);
  });

  it("listResponses returns responses when isFormClosed is true", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const formsApi = google.forms({ version: "v1" });
    vi.mocked(formsApi.forms.responses.list).mockResolvedValue({
      data: { responses: [{ responseId: "r1" }] },
    } as never);

    const result = await client.listResponses("abc", true);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual([{ responseId: "r1" }]);
    }
    expect(formsApi.forms.get).not.toHaveBeenCalled();
  });

  it("listResponses returns error when isFormClosed is false", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const result = await client.listResponses("abc", false);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("still accepting responses");
    }
  });

  it("listResponses returns empty array when no responses exist", async () => {
    const { createFormsClient } = await import("../../../src/integrations/forms/client.js");
    const client = createFormsClient();

    const formsApi = google.forms({ version: "v1" });
    vi.mocked(formsApi.forms.responses.list).mockResolvedValue({
      data: { responses: undefined },
    } as never);

    const result = await client.listResponses("abc", true);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual([]);
    }
  });
});
