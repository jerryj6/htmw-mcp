#!/usr/bin/env node
import "./env.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { AuthManager } from "./auth.js";
import { ApiClient } from "./api.js";
import { readConfig } from "./config.js";
import { createMcpServer } from "./mcp.js";

try {
  const server = createMcpServer(new ApiClient(new AuthManager(readConfig())));
  await server.connect(new StdioServerTransport());
  const close = async () => {
    await server.close();
    process.exit(0);
  };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Failed to start HTMW MCP.");
  process.exitCode = 1;
}
