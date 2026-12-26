interface Updater {
  checkForUpdatesAndNotify(): Promise<unknown>;
  on(event: "error", cb: (err: unknown) => void): void;
}

/** Check for updates. Failures, such as being offline, are only logged. */
export async function startUpdateChecks(
  updater: Updater,
  log: (msg: string, err?: unknown) => void,
): Promise<void> {
  updater.on("error", (err) => log("Updater error:", err));
  try {
    await updater.checkForUpdatesAndNotify();
  } catch (err) {
    log("Update check failed:", err);
  }
}
