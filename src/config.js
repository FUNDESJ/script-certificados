import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

function booleanEnv(name, fallback = false) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return ["1", "true", "sim", "yes", "on"].includes(value.toLowerCase());
}

function integerEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
}

export const config = {
  rootDir,
  adminUrl: process.env.ADMIN_URL?.trim() || "",
  adminUser: process.env.ADMIN_USER?.trim() || "",
  adminPassword: process.env.ADMIN_PASSWORD ?? "",
  googleSheetUrl: process.env.GOOGLE_SHEET_URL?.trim() || "",
  sheetGid: process.env.SHEET_GID?.trim() || "0",
  dryRun: booleanEnv("DRY_RUN", true),
  headless: booleanEnv("HEADLESS", true),
  fastMode: booleanEnv("FAST_MODE", true),
  saveErrorScreenshots: booleanEnv("SAVE_ERROR_SCREENSHOTS", false),
  delayMs: Math.max(0, integerEnv("DELAY_MS", 0)),
  limit: Math.max(0, integerEnv("LIMIT", 0)),
  stopOnError: booleanEnv("STOP_ON_ERROR", false),
  reprocess: booleanEnv("REPROCESS", false),
  timeoutMs: Math.max(3000, integerEnv("TIMEOUT_MS", 12000)),
  submitTimeoutMs: Math.max(2000, integerEnv("SUBMIT_TIMEOUT_MS", 8000)),
  profileDir: path.join(rootDir, ".playwright-profile"),
  logsDir: path.join(rootDir, "logs"),
  historyFile: path.join(rootDir, "logs", "processados.json")
};

export function validateConfig() {
  const missing = [];

  if (!config.adminUrl) missing.push("ADMIN_URL");
  if (!config.adminUser) missing.push("ADMIN_USER");
  if (!config.adminPassword) missing.push("ADMIN_PASSWORD");
  if (!config.googleSheetUrl || config.googleSheetUrl.includes("COLE_A_URL")) {
    missing.push("GOOGLE_SHEET_URL");
  }

  if (missing.length > 0) {
    throw new Error(`Preencha no arquivo .env: ${missing.join(", ")}.`);
  }
}
