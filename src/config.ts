import type { Config } from "./types.js";

export const BASE_URL = "https://app.howthemarketworks.com";
export const SERVER_INFO = { name: "htmw-mcp", version: "2.0.0" };
export const REQUEST_TIMEOUT_MS = 30_000;

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (!env.HTMW_USERNAME?.trim() || !env.HTMW_PASSWORD) {
    throw new Error("Set HTMW_USERNAME and HTMW_PASSWORD before starting the server.");
  }
  return { username: env.HTMW_USERNAME.trim(), password: env.HTMW_PASSWORD };
}

export function readHttpConfig(env: NodeJS.ProcessEnv = process.env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  const token = env.MCP_AUTH_TOKEN;
  if (!token || token.length < 32) {
    throw new Error("HTTP mode requires MCP_AUTH_TOKEN with at least 32 characters.");
  }
  const allowedOrigins = (env.MCP_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of allowedOrigins) {
    if (new URL(origin).origin !== origin)
      throw new Error("MCP_ALLOWED_ORIGINS must contain exact origins without paths.");
  }
  return { port, token, host: env.HOST || "127.0.0.1", allowedOrigins };
}
