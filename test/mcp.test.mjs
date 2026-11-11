import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, callTool, toolDefinitions } from "../dist/mcp.js";
import { ApiClient } from "../dist/api.js";

const fakeApi = () => ({
  run: async () => {
    throw new Error("Unexpected upstream request");
  },
});
const names = [
  "get_portfolio",
  "get_quote",
  "search_symbol",
  "get_open_orders",
  "cancel_order",
  "execute_trade",
  "get_contest_rankings",
  "list_tournaments",
  "get_transaction_history",
];
const error = (result) => JSON.parse(result.content[0].text).error;

test("both entry points share exactly the nine simulator tools", async (t) => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(fakeApi());
  const client = new Client({ name: "test", version: "1" });
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  assert.deepEqual(
    (await client.listTools()).tools.map((tool) => tool.name),
    names,
  );
  assert.equal(client.getServerVersion().version, "2.0.0");
  const result = await client.callTool({ name: "execute_trade", arguments: { symbol: "AAPL" } });
  assert.equal(result.isError, true);
  assert.equal(error(result).code, "INVALID_ARGUMENTS");
});

test("mutation annotations and confirmation inputs are explicit", () => {
  for (const tool of toolDefinitions) {
    assert.equal(tool.inputSchema.type, "object");
    assert.equal(tool.inputSchema.additionalProperties, false);
    if (["execute_trade", "cancel_order"].includes(tool.name)) {
      assert.equal(tool.annotations.readOnlyHint, false);
      assert.equal(tool.annotations.destructiveHint, true);
      assert.ok(tool.inputSchema.required.includes("confirm"));
    } else assert.equal(tool.annotations.readOnlyHint, true);
  }
});

for (const [label, name, args] of [
  [
    "missing trade confirmation",
    "execute_trade",
    { symbol: "AAPL", action: "buy", quantity: 1, orderType: "market" },
  ],
  ["false confirmation", "cancel_order", { orderId: "123", confirm: false }],
  [
    "negative shares",
    "execute_trade",
    { symbol: "AAPL", action: "buy", quantity: -1, orderType: "market", confirm: true },
  ],
  [
    "fractional shares",
    "execute_trade",
    { symbol: "AAPL", action: "buy", quantity: 0.5, orderType: "market", confirm: true },
  ],
  [
    "missing limit price",
    "execute_trade",
    { symbol: "AAPL", action: "buy", quantity: 1, orderType: "limit", confirm: true },
  ],
  [
    "zero stop price",
    "execute_trade",
    { symbol: "AAPL", action: "sell", quantity: 1, orderType: "stop", stopPrice: 0, confirm: true },
  ],
  ["empty symbol", "get_quote", { symbol: " " }],
  ["invalid lookback", "get_transaction_history", { days: -1 }],
  ["unexpected arguments", "get_portfolio", { strategy: "auto" }],
]) {
  test(`rejects ${label} before any upstream request`, async () => {
    const result = await callTool(fakeApi(), name, args);
    assert.equal(result.isError, true);
    assert.equal(error(result).code, "INVALID_ARGUMENTS");
  });
}

test("removed strategy tools cannot execute", async () => {
  const result = await callTool(fakeApi(), "run_trade_bot", {});
  assert.equal(error(result).code, "UNKNOWN_TOOL");
});

test("whole tool operations serialize and the queue recovers after failure", async () => {
  const api = new ApiClient({});
  const sequence = [];
  const first = api.run(async () => {
    sequence.push("first");
    throw new Error("failed");
  });
  const second = api.run(async () => {
    sequence.push("second");
    return 2;
  });
  await assert.rejects(first, /failed/);
  assert.equal(await second, 2);
  assert.deepEqual(sequence, ["first", "second"]);
});
