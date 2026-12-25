import { describe, expect, it, vi } from "vitest";
import { startUpdateChecks } from "./updater";

describe("startUpdateChecks", () => {
  it("swallows a rejected update check and logs it", async () => {
    const offline = new Error("offline");
    const log = vi.fn();
    const fake = {
      checkForUpdatesAndNotify: () => Promise.reject(offline),
      on: () => {},
    };

    await expect(startUpdateChecks(fake, log)).resolves.toBeUndefined();

    expect(log).toHaveBeenCalledWith(expect.any(String), offline);
  });

  it("logs updater error events", async () => {
    const failure = new Error("bad signature");
    const log = vi.fn();
    let emitError: (err: unknown) => void = () => {};
    const fake = {
      checkForUpdatesAndNotify: () => Promise.resolve(null),
      on: (_event: "error", cb: (err: unknown) => void) => {
        emitError = cb;
      },
    };
    await startUpdateChecks(fake, log);
    expect(log).not.toHaveBeenCalled();

    emitError(failure);

    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
  });
});
