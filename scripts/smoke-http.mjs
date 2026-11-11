import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = new URL(process.env.MCP_BASE_URL || "http://127.0.0.1:3000");
const token = process.env.MCP_AUTH_TOKEN;
if (!token) throw new Error("Set MCP_AUTH_TOKEN to your server's bearer token.");
if (base.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) {
  throw new Error("Use HTTPS for a remote server.");
}

const health = await fetch(new URL("/health", base), { signal: AbortSignal.timeout(30_000) });
assert.equal(health.status, 200, "Health endpoint must return HTTP 200.");
assert.equal((await health.json()).name, "htmw-mcp");
const unauthenticated = await fetch(new URL("/mcp", base), {
  signal: AbortSignal.timeout(30_000),
});
assert.equal(unauthenticated.status, 401, "MCP must reject unauthenticated requests.");

const client = new Client({ name: "htmw-deployment-check", version: "1.0.0" });
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", base), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    [
      "get_portfolio",
      "get_quote",
      "search_symbol",
      "get_open_orders",
      "get_transaction_history",
      "list_tournaments",
      "get_contest_rankings",
      "execute_trade",
      "cancel_order",
    ].sort(),
  );
  console.log("Passed: health, bearer authentication, MCP connection, and all nine tools.");
  console.log("No HTMW account requests or orders were made.");
} finally {
  await client.close();
}
