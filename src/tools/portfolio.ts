import type { ApiClient } from "../api.js";
import type { Portfolio, Position } from "../types.js";
import { getOpenOrders } from "./orders.js";
import { AJAX_HEADERS, PAGE_LIMIT, checkPage, context, number, pageHtml, rows } from "./shared.js";

export async function getPortfolio(api: ApiClient): Promise<Portfolio> {
  const $ = await api.getHtml("/accounting/openpositions");
  context($);
  const portfolioValue = number($("#portfolioValue").text());
  const cashBalance = number($("#cashBalance").text());
  const buyingPower = number($("#buyingPower").text());
  const hash = $.html().match(/hash\s*:\s*['"]([^'"]+)['"]/)?.[1];
  if (!hash) throw new Error("HTMW position request token was not found on the page.");
  const positions: Position[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < PAGE_LIMIT; index++) {
    const query = new URLSearchParams({
      pageIndex: String(index),
      pageSize: "50",
      securityType: "Equities",
      sortField: "CreateDate",
      sortDirection: "DESC",
      hash,
    });
    const { html, total } = await pageHtml(
      await api.get(`/accounting/openpositionsbysecuritytype?${query}`, AJAX_HEADERS),
    );
    checkPage(html, seen);
    const page = parsePositions(html);
    positions.push(...page);
    if (page.length < 50 || (total !== undefined && positions.length >= total)) {
      return {
        portfolioValue,
        cashBalance,
        buyingPower,
        positions,
        openOrders: await getOpenOrders(api),
      };
    }
  }
  throw new Error("HTMW positions exceeded the pagination limit.");
}

export function parsePositions(html: string): Position[] {
  const $ = rows(html);
  const positions: Position[] = [];
  $("tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 8) return;
    const symbol = $(cells[0]).find("a").first().text().trim();
    if (!symbol) return;
    positions.push({
      symbol,
      name: $(cells[0]).text().replace(symbol, "").trim(),
      shares: number($(cells[2]).text()),
      avgCost: number($(cells[3]).text()),
      currentPrice: number($(cells[4]).text()),
      marketValue: number($(cells[6]).text()),
      gainLoss: number($(cells[7]).find("span").text()),
      gainLossPercent: number($(cells[7]).find("small").text()),
    });
  });
  if (
    !positions.length &&
    $("tr td").length >= 8 &&
    !/no (?:open )?positions/i.test($("tr").text())
  ) {
    throw new Error("HTMW position rows could not be parsed.");
  }
  return positions;
}
