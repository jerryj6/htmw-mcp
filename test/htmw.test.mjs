import test from "node:test";
import assert from "node:assert/strict";
import * as cheerio from "cheerio";
import { getPortfolio, parsePositions } from "../dist/tools/portfolio.js";
import { getOpenOrders, cancelOrder } from "../dist/tools/orders.js";
import { getTransactionHistory, parseTransactions } from "../dist/tools/transactions.js";
import { getRankings } from "../dist/tools/rankings.js";
import { executeTrade } from "../dist/tools/trades.js";
import { getQuote } from "../dist/tools/symbols.js";
import { callTool } from "../dist/mcp.js";

const json = (data) =>
  new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
const contextHtml =
  '<section class="summary" data-accountid="42"></section><select id="ddlTournaments"><option value="7" selected>Test contest</option></select><input name="__RequestVerificationToken" value="csrf">';
const positionRow = (symbol) =>
  `<tr><td><a>${symbol}</a>Test</td><td></td><td>2</td><td>$50</td><td>$55</td><td></td><td>$110</td><td><span>$10</span><small>(10%)</small></td></tr>`;
const orderRow = (id) =>
  `<tr><td>10/6/2026</td><td>Limit - Buy</td><td>AAPL</td><td>2</td><td>$50</td><td></td><td></td><td></td><td>${id}</td><td><a class="btn-cancel-order" data-order-conf="${id}"></a></td></tr>`;

function api(overrides = {}) {
  return {
    auth: { username: "testuser", getCookieString: async () => "" },
    run: (fn) => fn(),
    getHtml: async () => cheerio.load(contextHtml),
    ...overrides,
  };
}

test("portfolio follows all position pages and includes open orders", async () => {
  const client = api({
    getHtml: async () =>
      cheerio.load(
        `${contextHtml}<span id="portfolioValue">$1,000</span><span id="cashBalance">$900</span><span id="buyingPower">$900</span><script>var hash = "not-used"; var x = {hash: "page-token"};</script>`,
      ),
    get: async (path) => {
      const page = Number(new URL(path, "https://example.com").searchParams.get("pageIndex"));
      return json({
        Html: page
          ? positionRow("LAST")
          : Array.from({ length: 50 }, (_, i) => positionRow(`S${i}`)).join(""),
      });
    },
    post: async () => json({ Html: orderRow("123") }),
  });
  const result = await getPortfolio(client);
  assert.equal(result.positions.length, 51);
  assert.equal(result.positions.at(-1).symbol, "LAST");
  assert.equal(result.openOrders[0].orderId, "123");
  assert.equal(result.cashBalance, 900);
});

test("portfolio does not turn an upstream pagination failure into partial success", async () => {
  const client = api({
    getHtml: async () =>
      cheerio.load(
        `${contextHtml}<span id="portfolioValue">1000</span><span id="cashBalance">900</span><span id="buyingPower">900</span><script>var x = {hash: 'token'};</script>`,
      ),
    get: async (path) => {
      if (path.includes("pageIndex=1")) throw new Error("page two failed");
      return json({ Html: Array.from({ length: 50 }, (_, i) => positionRow(`S${i}`)).join("") });
    },
  });
  await assert.rejects(getPortfolio(client), /page two failed/);
});

test("open orders are not limited to the past 30 days and paginate completely", async () => {
  const client = api({
    post: async (_path, body) => {
      assert.equal(body.get("startDate"), "1/1/2000");
      return json({
        Html:
          body.get("pageIndex") === "0"
            ? Array.from({ length: 100 }, (_, i) => orderRow(String(i))).join("")
            : orderRow("last"),
      });
    },
  });
  assert.equal((await getOpenOrders(client)).length, 101);
});

test("repeated pages produce an explicit error instead of looping or duplicating data", async () => {
  const client = api({
    post: async () =>
      json({ Html: Array.from({ length: 100 }, (_, i) => orderRow(String(i))).join("") }),
  });
  await assert.rejects(getOpenOrders(client), /repeated a page/);
});

test("parsers preserve negative values and handle non-trade transactions", () => {
  const html = positionRow("AAPL").replace("$10", "($10)").replace("(10%)", "(-10%)");
  assert.equal(parsePositions(html)[0].gainLoss, -10);
  const transaction =
    "<tr><td></td><td>10/6/2026</td><td>Dividend</td><td>-</td><td>AAPL</td><td>-</td><td>$1.25</td></tr>";
  assert.equal(parseTransactions(transaction)[0].amount, 1.25);
});

test("transaction request failure is visible", async () => {
  await assert.rejects(
    getTransactionHistory(
      api({
        get: async () => {
          throw new Error("upstream failed");
        },
      }),
    ),
    /upstream failed/,
  );
});

test("rankings include the true last page and explicit tournament overrides env", async (t) => {
  const old = process.env.HTMW_TOURNAMENT_ID;
  process.env.HTMW_TOURNAMENT_ID = "99";
  t.after(() => {
    if (old === undefined) delete process.env.HTMW_TOURNAMENT_ID;
    else process.env.HTMW_TOURNAMENT_ID = old;
  });
  const client = api({
    getJson: async (path) => {
      const params = new URL(path, "https://example.com").searchParams;
      assert.equal(params.get("tournamentID"), "7");
      const offset = Number(params.get("pageIndex")) * 100;
      const count = offset ? 1 : 100;
      return {
        TotalCount: 101,
        Data: Array.from({ length: count }, (_, i) => ({
          Rank: offset + i + 1,
          Username: offset ? "testuser" : `user${i}`,
          PortfolioValue: 1000,
          PercentGain: 1,
        })),
      };
    },
  });
  const result = await getRankings(client, "7");
  assert.equal(result.userRank, 101);
  assert.equal(result.bottomRankings[0].rank, 101);
  assert.equal(result.totalParticipants, 101);
});

test("unknown quote fields are null and invalid price fails", async () => {
  const result = await getQuote(
    api({ post: async () => json({ Success: true, UnitPrice: 100 }) }),
    "AAPL",
  );
  assert.equal(result.bid, null);
  await assert.rejects(
    getQuote(api({ post: async () => json({ Success: true }) }), "AAPL"),
    /valid price/,
  );
});

test("a rejected preview never submits an order", async () => {
  const requests = [];
  const client = api({
    post: async (path) => {
      requests.push(path);
      if (path === "/trading/getprice") return json({ Success: true, UnitPrice: 100 });
      return json({ Success: false, ErrorMessage: "Not enough buying power" });
    },
  });
  await assert.rejects(
    executeTrade(client, { symbol: "AAPL", action: "buy", quantity: 1, orderType: "market" }),
    /buying power/,
  );
  assert.ok(!requests.includes("/trading/placeorderv2"));
});

test("a confirmed limit order previews and submits exactly once with the chosen price", async () => {
  const requests = [];
  const client = api({
    post: async (path, body) => {
      requests.push(path);
      if (path === "/trading/getprice") return json({ Success: true, UnitPrice: 100 });
      assert.equal(body.get("Price"), "90.00");
      assert.equal(body.get("OrderExpiration"), "2");
      return json({ Success: true, OrderConf: "456" });
    },
  });
  const result = await executeTrade(client, {
    symbol: "AAPL",
    action: "buy",
    quantity: 1,
    orderType: "limit",
    limitPrice: 90,
    duration: "gtc",
  });
  assert.equal(result.orderId, "456");
  assert.deepEqual(requests, [
    "/trading/getprice",
    "/trading/previeworderv2",
    "/trading/placeorderv2",
  ]);
});

test("HTTP 200 does not hide an upstream cancellation rejection", async () => {
  const client = api({
    post: async () => json({ Success: false, ErrorMessage: "Already filled" }),
  });
  assert.equal((await cancelOrder(client, "123")).success, false);
  assert.equal(
    (await callTool(client, "cancel_order", { orderId: "123", confirm: true })).isError,
    true,
  );
});

test("portfolio labels and percent parentheses follow HTMW's live markup", () => {
  const row = positionRow("AAPL");
  assert.equal(parsePositions(row)[0].gainLossPercent, 10);
});

test("empty tournament selectors fall back to the active trading page's embedded context", async () => {
  const client = api({
    getHtml: async (path) =>
      cheerio.load(
        path === "/trading/equities"
          ? `${contextHtml.replace('<option value="7" selected>Test contest</option>', "")}<input name="TournamentID" value="0"><script>var rule = {tournamentID: '123456', ruleID: 12};</script>`
          : contextHtml.replace('<option value="7" selected>Test contest</option>', ""),
      ),
    getJson: async (path) => {
      assert.equal(new URL(path, "https://example.com").searchParams.get("tournamentID"), "123456");
      return { Data: [], TotalCount: 0 };
    },
  });
  assert.equal((await getRankings(client)).tournamentId, "123456");
});

test("rankings respect ShowNext and expose the upstream snapshot date", async () => {
  let pages = 0;
  const client = api({
    getJson: async () => ({
      Data: [{ Rank: ++pages, Username: "someone", PortfolioValue: 1000, PercentGain: 0 }],
      ShowNext: pages < 2,
      TimestampHtml: "This is as of: May 29, 2026",
    }),
  });
  const result = await getRankings(client, "7");
  assert.equal(result.totalParticipants, 2);
  assert.equal(result.asOf, "This is as of: May 29, 2026");
});
