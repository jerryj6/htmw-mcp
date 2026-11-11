import type { ApiClient } from "../api.js";
import { getQuote } from "./symbols.js";
import type { TradeParams } from "../types.js";
import { context } from "./shared.js";
import * as cheerio from "cheerio";

interface TradeResponse {
  Success?: boolean;
  ErrorMessage?: string;
  TradeButtonsHtml?: string;
  OrderConf?: string | number;
}

/**
 * Execute a buy or sell trade
 */
export async function executeTrade(
  api: ApiClient,
  params: TradeParams,
): Promise<{ success: boolean; message: string; orderId?: string }> {
  const { symbol, action, quantity, orderType, limitPrice, stopPrice, duration } = params;

  if (!Number.isSafeInteger(quantity) || quantity <= 0)
    throw new Error("Quantity must be a positive integer.");
  // 1. Get Context (AccountID, TournamentID) and Market Status from Trading Page
  const $ = await api.getHtml("/trading/equities");

  const { accountId, tournamentId, token: requestVerificationToken } = context($);
  const isMarketOpenScraped = $('input[name="IsMarketOpen"]').val()?.toString() || "False";
  if (!tournamentId || tournamentId === "0")
    throw new Error("HTMW tournament context was not found on the trading page.");

  // 2. Get current price context
  let lastPrice = 0;
  try {
    const quote = await getQuote(api, symbol);
    lastPrice = quote.lastPrice;
  } catch {
    throw new Error("Could not obtain the HTMW quote needed to preview this order.");
  }

  // 3. Construct Payload mapping
  const sideMap: Record<string, string> = {
    buy: "1",
    sell: "2",
    short: "3",
    cover: "4",
  };

  const typeMap: Record<string, string> = {
    market: "1",
    limit: "2",
    stop: "3",
  };

  let submitPrice = lastPrice;
  if (orderType === "limit") {
    if (!limitPrice || limitPrice <= 0) throw new Error("A positive limitPrice is required.");
    submitPrice = limitPrice;
  } else if (orderType === "stop") {
    if (!stopPrice || stopPrice <= 0) throw new Error("A positive stopPrice is required.");
    submitPrice = stopPrice;
  }

  const payload = new URLSearchParams();
  payload.set("TournamentID", String(tournamentId));
  payload.set("AccountID", String(accountId));
  payload.set("OrderSide", sideMap[action]);
  payload.set("Symbol", symbol.toUpperCase());
  payload.set("Quantity", quantity.toString());
  payload.set("OrderType", typeMap[orderType]);
  payload.set("Price", submitPrice.toFixed(2));
  payload.set("OrderExpiration", duration === "gtc" ? "2" : "1");
  payload.set("Exchange", "US");
  payload.set("SecurityType", "Equities");
  payload.set("IsMarketOpen", isMarketOpenScraped as string);
  payload.set("QuantityType", "Amount");
  payload.set("Currency", "9"); // 9 is usually USD Context in HTMW

  // ASP.NET hidden fields
  payload.set("hidOrderSide", sideMap[action]);
  payload.set("hidOrderType", orderType === "market" ? "1" : "0");
  payload.set("hidExchange", "US");
  payload.set("hidTournamentID", String(tournamentId));
  payload.set("hidAccountID", String(accountId));

  if (requestVerificationToken) {
    payload.set("__RequestVerificationToken", String(requestVerificationToken));
  }

  // 4. Send preview request
  const previewResponse = await api.post("/trading/previeworderv2", payload, {
    Referer: "https://app.howthemarketworks.com/trading/equities",
    "X-Requested-With": "XMLHttpRequest",
  });

  if (!previewResponse.ok) {
    throw new Error(`Order preview failed (${previewResponse.status}).`);
  }

  const previewData = (await previewResponse.json()) as TradeResponse;
  if (previewData.Success !== true) {
    throw new Error(previewData.ErrorMessage || "Preview failed");
  }

  // 5. Send place order request
  const placeResponse = await api.post("/trading/placeorderv2", payload, {
    Referer: "https://app.howthemarketworks.com/trading/equities",
    "X-Requested-With": "XMLHttpRequest",
  });

  if (!placeResponse.ok) {
    return { success: false, message: `Order placement failed (${placeResponse.status}).` };
  }

  const placeData = (await placeResponse.json()) as TradeResponse;

  // 6. Handle response
  if (placeData.Success === true) {
    const $success = cheerio.load(placeData.TradeButtonsHtml || "");
    const successMsg =
      $success(".alert-box.success, .callout.success").text().trim() || "Order placed successfully";

    return {
      success: true,
      message: successMsg,
      orderId: placeData.OrderConf ? String(placeData.OrderConf) : undefined,
    };
  } else {
    return {
      success: false,
      message: placeData.ErrorMessage || "Trade failed",
    };
  }
}
