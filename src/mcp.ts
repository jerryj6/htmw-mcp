import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { SERVER_INFO } from "./config.js";
import type { ApiClient } from "./api.js";
import { getPortfolio } from "./tools/portfolio.js";
import { searchSymbol, getQuote } from "./tools/symbols.js";
import { getOpenOrders, cancelOrder } from "./tools/orders.js";
import { executeTrade } from "./tools/trades.js";
import { getRankings, discoverTournaments } from "./tools/rankings.js";
import { getTransactionHistory } from "./tools/transactions.js";

const symbol = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9.^=-]+$/)
  .describe("Stock ticker, such as AAPL or BRK.B.");
const positivePrice = z.number().finite().positive();
const confirmation = z
  .literal(true)
  .describe("Set true only when the user has requested this specific order action.");
const schemas = {
  get_portfolio: z.strictObject({}),
  get_quote: z.strictObject({ symbol }),
  search_symbol: z.strictObject({
    query: z.string().trim().min(1).max(100).describe("Company name or partial ticker."),
  }),
  get_open_orders: z.strictObject({}),
  cancel_order: z.strictObject({
    orderId: z.string().trim().min(1).max(100).describe("Order ID returned by get_open_orders."),
    confirm: confirmation,
  }),
  execute_trade: z
    .strictObject({
      symbol,
      action: z
        .enum(["buy", "sell", "short", "cover"])
        .describe("Order side; availability depends on contest rules."),
      quantity: z
        .number()
        .int()
        .positive()
        .max(Number.MAX_SAFE_INTEGER)
        .describe("Whole number of shares."),
      orderType: z.enum(["market", "limit", "stop"]),
      limitPrice: positivePrice.optional().describe("Required for a limit order."),
      stopPrice: positivePrice.optional().describe("Required for a stop order."),
      duration: z.enum(["day", "gtc"]).optional().describe("Order expiration; defaults to day."),
      confirm: confirmation,
    })
    .refine((args) => args.orderType !== "limit" || args.limitPrice !== undefined, {
      message: "limitPrice is required for limit orders.",
      path: ["limitPrice"],
    })
    .refine((args) => args.orderType !== "stop" || args.stopPrice !== undefined, {
      message: "stopPrice is required for stop orders.",
      path: ["stopPrice"],
    }),
  get_contest_rankings: z.strictObject({
    tournamentId: z
      .string()
      .regex(/^\d+$/)
      .optional()
      .describe("Contest ID; overrides HTMW_TOURNAMENT_ID, otherwise auto-discovered."),
    rankingType: z.enum(["Overall", "Weekly", "Monthly"]).optional(),
  }),
  list_tournaments: z.strictObject({}),
  get_transaction_history: z.strictObject({
    days: z
      .number()
      .int()
      .min(1)
      .max(3650)
      .optional()
      .describe("Days to look back; defaults to 30."),
  }),
};

type ToolName = keyof typeof schemas;
const descriptions: Record<ToolName, string> = {
  get_portfolio: "Get the active HTMW account's balances, stock positions, and open orders.",
  get_quote:
    "Get the HTMW price quote for a stock. Quotes follow the simulator's data availability and delay.",
  search_symbol: "Search HTMW for stock symbols by company name or ticker.",
  get_open_orders: "Get all pending orders in the active HTMW account.",
  cancel_order:
    "Cancel one pending HTMW order after the user requests its cancellation. Requires confirm=true.",
  execute_trade:
    "Place one user-requested simulated stock order on HTMW. Requires confirm=true and a price for limit/stop orders.",
  get_contest_rankings:
    "Get the top and bottom five contest participants and your rank when your login matches the displayed name.",
  list_tournaments: "List contests available in the HTMW account's tournament selector.",
  get_transaction_history:
    "Get the active HTMW account's transactions over a specified number of days.",
};

export const toolDefinitions: Tool[] = Object.entries(schemas).map(([name, schema]) => {
  const writes = name === "execute_trade" || name === "cancel_order";
  return {
    name,
    description: descriptions[name as ToolName],
    inputSchema: z.toJSONSchema(schema) as Tool["inputSchema"],
    annotations: {
      readOnlyHint: !writes,
      destructiveHint: writes,
      idempotentHint: !writes,
      openWorldHint: true,
    },
  };
});

function errorResult(code: string, message: string, details?: unknown): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } }),
      },
    ],
  };
}

export async function callTool(
  api: ApiClient,
  name: string,
  input: unknown,
): Promise<CallToolResult> {
  if (!Object.hasOwn(schemas, name)) return errorResult("UNKNOWN_TOOL", `Unknown tool: ${name}`);
  const parsed = schemas[name as ToolName].safeParse(input ?? {});
  if (!parsed.success)
    return errorResult("INVALID_ARGUMENTS", "Check the tool's input schema.", parsed.error.issues);
  try {
    const result = await api.run(async () => {
      const args = parsed.data;
      switch (name) {
        case "get_portfolio":
          return getPortfolio(api);
        case "get_quote":
          return getQuote(api, (args as z.infer<typeof schemas.get_quote>).symbol);
        case "search_symbol":
          return searchSymbol(api, (args as z.infer<typeof schemas.search_symbol>).query);
        case "get_open_orders":
          return getOpenOrders(api);
        case "cancel_order":
          return cancelOrder(api, (args as z.infer<typeof schemas.cancel_order>).orderId);
        case "execute_trade":
          return executeTrade(api, args as z.infer<typeof schemas.execute_trade>);
        case "get_contest_rankings": {
          const rankingArgs = args as z.infer<typeof schemas.get_contest_rankings>;
          return getRankings(api, rankingArgs.tournamentId, rankingArgs.rankingType);
        }
        case "list_tournaments":
          return discoverTournaments(api);
        case "get_transaction_history":
          return getTransactionHistory(
            api,
            (args as z.infer<typeof schemas.get_transaction_history>).days,
          );
      }
    });
    if (result && typeof result === "object" && "success" in result && result.success === false) {
      return errorResult(
        "HTMW_REJECTED",
        "message" in result ? String(result.message) : "HTMW rejected the request.",
      );
    }
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    return errorResult(
      "HTMW_REQUEST_FAILED",
      error instanceof Error ? error.message : "HTMW request failed.",
    );
  }
}

export function createMcpServer(api: ApiClient): Server {
  const server = new Server(SERVER_INFO, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolDefinitions }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) =>
    callTool(api, params.name, params.arguments),
  );
  return server;
}
