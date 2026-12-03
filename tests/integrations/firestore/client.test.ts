import { describe, it, expect, vi, beforeEach } from "vitest";

const mockInitializeApp = vi.fn();
const mockGetApps = vi.fn();
const mockGetFirestore = vi.fn();
const mockApplicationDefault = vi.fn();

vi.mock("firebase-admin/app", () => ({
  initializeApp: mockInitializeApp,
  getApps: mockGetApps,
  applicationDefault: mockApplicationDefault,
}));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: mockGetFirestore,
}));

vi.mock("../../../src/utils/config", () => ({
  loadConfig: () => ({ FIREBASE_PROJECT_ID: "test-project" }),
}));

describe("getDb", () => {
  beforeEach(() => {
    vi.resetModules();
    mockInitializeApp.mockReset();
    mockGetApps.mockReset();
    mockGetFirestore.mockReset();
    mockApplicationDefault.mockReset();
    mockGetApps.mockReturnValue([]);
  });

  it("initializes the app and returns a Firestore instance", async () => {
    const fakeDb = { type: "firestore" };
    mockGetFirestore.mockReturnValue(fakeDb);

    const { getDb } = await import("../../../src/integrations/firestore/client.js");
    const result = getDb();

    expect(mockInitializeApp).toHaveBeenCalledOnce();
    expect(mockGetFirestore).toHaveBeenCalledOnce();
    expect(result).toBe(fakeDb);
  });

  it("returns the cached instance on subsequent calls", async () => {
    const fakeDb = { type: "firestore" };
    mockGetFirestore.mockReturnValue(fakeDb);

    const { getDb } = await import("../../../src/integrations/firestore/client.js");
    getDb();
    getDb();

    expect(mockInitializeApp).toHaveBeenCalledOnce();
    expect(mockGetFirestore).toHaveBeenCalledOnce();
  });

  it("skips initializeApp when an app already exists", async () => {
    const fakeDb = { type: "firestore" };
    mockGetApps.mockReturnValue([{ name: "[DEFAULT]" }]);
    mockGetFirestore.mockReturnValue(fakeDb);

    const { getDb } = await import("../../../src/integrations/firestore/client.js");
    const result = getDb();

    expect(mockInitializeApp).not.toHaveBeenCalled();
    expect(mockGetFirestore).toHaveBeenCalledOnce();
    expect(result).toBe(fakeDb);
  });
});
