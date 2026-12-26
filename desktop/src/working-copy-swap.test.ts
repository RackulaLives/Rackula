import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import { workingCopySwapScript } from "./working-copy-swap";

const COPY = "Rackula:autosave";
const OWNER = "Rackula:desktop-data-dir";

let items: Map<string, string>;
/** Decides whether a write fails, as it does when storage is full. */
let isFull: (key: string, value: string) => boolean;

const localStorage = {
  getItem: (key: string) => items.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (isFull(key, value)) throw new Error("QuotaExceededError");
    items.set(key, value);
  },
  removeItem: (key: string) => {
    items.delete(key);
  },
};

const BLANK_URL = "rackula://app/__desktop/blank";

const swapTo = (dataDir: string, page = BLANK_URL) =>
  runInNewContext(workingCopySwapScript(dataDir, BLANK_URL), {
    localStorage,
    location: { href: page },
  });

beforeEach(() => {
  items = new Map();
  isFull = () => false;
});

describe("workingCopySwapScript", () => {
  it("claims an unowned working copy without changing it", () => {
    items.set(COPY, "layout");

    swapTo("/a");

    expect(Object.fromEntries(items)).toEqual({
      [COPY]: "layout",
      [OWNER]: "/a",
    });
  });

  it("leaves the working copy alone when the folder is unchanged", () => {
    swapTo("/a");
    items.set(COPY, "layout");
    const before = new Map(items);

    swapTo("/a");

    expect(items).toEqual(before);
  });

  it("sets the old folder's copy aside and starts the new folder clean", () => {
    items.set(COPY, "layout a");
    swapTo("/a");

    swapTo("/b");

    expect(Object.fromEntries(items)).toEqual({
      "Rackula:desktop-autosave:/a": "layout a",
      [OWNER]: "/b",
    });
  });

  it("restores a folder's copy when switching back", () => {
    items.set(COPY, "layout a");
    swapTo("/a");
    swapTo("/b");
    items.set(COPY, "layout b");

    swapTo("/a");
    expect(items.get(COPY)).toBe("layout a");
    expect(items.get(OWNER)).toBe("/a");

    swapTo("/b");
    expect(items.get(COPY)).toBe("layout b");
  });

  it("does not bring back a copy the folder no longer has", () => {
    items.set(COPY, "layout a");
    swapTo("/a");
    swapTo("/b");
    swapTo("/a");
    items.delete(COPY);

    swapTo("/b");
    swapTo("/a");

    expect(items.has(COPY)).toBe(false);
  });

  it("refuses to run on any page but the blank one", () => {
    items.set(COPY, "layout a");
    swapTo("/a");
    const before = new Map(items);

    expect(() => swapTo("/b", "rackula://app/")).toThrow(
      "The blank page is not showing",
    );

    expect(items).toEqual(before);
  });

  it("handles quotes and backslashes in folder paths", () => {
    const path = `C:\\Users\\O'Brien\\"rack"`;
    items.set(COPY, "layout");

    swapTo(path);
    expect(items.get(OWNER)).toBe(path);

    swapTo("/b");
    expect(items.get(`Rackula:desktop-autosave:${path}`)).toBe("layout");
  });

  it("keeps the working copy when storage is full", () => {
    items.set(COPY, "layout a");
    swapTo("/a");
    isFull = () => true;

    expect(() => swapTo("/b")).toThrow("QuotaExceededError");

    expect(items.get(COPY)).toBe("layout a");
    expect(items.get(OWNER)).toBe("/a");
  });

  it("puts the working copy back when a later write fails", () => {
    items.set(COPY, "layout a");
    swapTo("/a");
    isFull = (key, value) => key === OWNER && value === "/b";

    expect(() => swapTo("/b")).toThrow("QuotaExceededError");

    expect(items.get(COPY)).toBe("layout a");
    expect(items.get(OWNER)).toBe("/a");
  });
});
