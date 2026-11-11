import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { createHttpApp } from "../dist/server.js";
import { readConfig, readHttpConfig } from "../dist/config.js";

const token = "test-token-with-at-least-32-characters";
const api = {
  run: async () => {
    throw new Error("No upstream calls allowed");
  },
};
const config = { port: 3000, host: "127.0.0.1", token, allowedOrigins: [] };
const headers = { Authorization: `Bearer ${token}` };

async function httpServer(t) {
  const server = createHttpApp(api, config).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test("configuration fails clearly without credentials or an HTTP token", () => {
  assert.throws(() => readConfig({}), /HTMW_USERNAME/);
  assert.throws(() => readHttpConfig({}), /MCP_AUTH_TOKEN/);
  assert.throws(() => readHttpConfig({ MCP_AUTH_TOKEN: token, PORT: "0" }), /PORT/);
});

test("stdio initializes with PORT set and stdout stays valid MCP", async (t) => {
  const client = new Client({ name: "stdio-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: { HTMW_USERNAME: "test", HTMW_PASSWORD: "fake", PORT: "3000" },
    stderr: "pipe",
  });
  t.after(() => client.close());
  await client.connect(transport);
  assert.equal((await client.listTools()).tools.length, 9);
  const result = await client.callTool({ name: "cancel_order", arguments: { orderId: "123" } });
  assert.equal(result.isError, true);
});

test("HTTP health is public; MCP endpoints require bearer auth and reject browser origins", async (t) => {
  const url = await httpServer(t);
  assert.equal((await fetch(`${url}/health`)).status, 200);
  assert.equal((await (await fetch(`${url}/health`)).json()).version, "2.0.0");
  for (const path of ["/mcp", "/sse", "/messages"])
    assert.equal((await fetch(url + path)).status, 401);
  assert.equal(
    (await fetch(`${url}/mcp`, { headers: { ...headers, Origin: "https://evil.example" } })).status,
    403,
  );
  assert.equal(
    (await fetch(`${url}/messages?sessionId=unknown`, { method: "POST", headers })).status,
    404,
  );
});

test("Streamable HTTP initializes, lists tools, and returns validation errors", async (t) => {
  const url = await httpServer(t);
  const client = new Client({ name: "http-test", version: "1" });
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers } }),
  );
  assert.equal((await client.listTools()).tools.length, 9);
  assert.equal((await client.callTool({ name: "execute_trade", arguments: {} })).isError, true);
});

test("legacy SSE keeps simultaneous client connections independent", async (t) => {
  const url = await httpServer(t);
  const clients = [
    new Client({ name: "sse-one", version: "1" }),
    new Client({ name: "sse-two", version: "1" }),
  ];
  t.after(async () => {
    for (const client of clients) await client.close();
  });
  for (const [index, client] of clients.entries()) {
    await client.connect(
      new SSEClientTransport(new URL(`${url}/${index ? "mcp" : "sse"}`), {
        requestInit: { headers },
        eventSourceInit: {
          fetch: (url, options) =>
            fetch(url, { ...options, headers: { ...options?.headers, ...headers } }),
        },
      }),
    );
  }
  for (const client of clients) assert.equal((await client.listTools()).tools.length, 9);
  await clients[0].close();
  assert.equal((await clients[1].listTools()).tools.length, 9);
});
