import type { ApiClient } from "../api.js";
import type { Quote, SymbolSearchResult } from "../types.js";

export async function searchSymbol(api: ApiClient, query: string): Promise<SymbolSearchResult[]> {
  const params = new URLSearchParams({
    q: query,
    exchanges: "US",
    securityTypes: "Equities",
    equitiesType: "All",
  });
  const results = await api.getJson<unknown>(`/quotes/searchsymbol?${params}`);
  if (!Array.isArray(results)) throw new Error("HTMW returned an unexpected symbol search format.");
  return results.map((result: string | Record<string, unknown>) => {
    if (typeof result === "string")
      return { symbol: result, name: "", exchange: "US", securityType: "Stock" };
    return {
      symbol: String(result.Symbol || result.symbol || result.Value || result.value || ""),
      name: String(
        result.Name || result.name || result.Label || result.label || result.Description || "",
      ),
      exchange: String(result.Exchange || result.exchange || "US"),
      securityType: String(result.Type || result.type || "Stock"),
    };
  });
}

export async function getQuote(api: ApiClient, symbol: string): Promise<Quote> {
  const body = new URLSearchParams({
    symbol: symbol.toUpperCase(),
    exchange: "US",
    equitiesType: "All",
  });
  const data = (await (await api.post("/trading/getprice", body)).json()) as Record<
    string,
    unknown
  >;
  if (data.Success === false)
    throw new Error(String(data.ErrorMessage || "HTMW could not quote this symbol."));
  const lastPrice = Number(data.UnitPrice);
  if (!Number.isFinite(lastPrice) || lastPrice <= 0)
    throw new Error("HTMW did not return a valid price for this symbol.");
  const optional = (value: unknown): number | null =>
    value !== undefined && value !== null && value !== "" && Number.isFinite(Number(value))
      ? Number(value)
      : null;
  return {
    symbol: String(data.Symbol || symbol.toUpperCase()),
    name: String(data.CompanyName || ""),
    lastPrice,
    change: optional(data.DayChange),
    changePercent: optional(data.DayChangePercent),
    bid: optional(data.Bid),
    ask: optional(data.Ask),
    volume: optional(data.Volume),
  };
}
