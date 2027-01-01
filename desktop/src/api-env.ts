/** Environment for the in-process API: production mode, no auth, one local user. */
export function desktopApiEnv(dataDir: string): Record<string, string> {
  return {
    NODE_ENV: "production",
    RACKULA_AUTH_MODE: "none",
    CORS_ORIGIN: "rackula://app",
    RACKULA_MAX_LAYOUTS: "10000",
    DATA_DIR: dataDir,
  };
}
