import type { ApiClient } from "../api.js";
import type { OpenOrder, MutationResult } from "../types.js";
import * as cheerio from "cheerio";
import {
  AJAX_HEADERS,
  PAGE_LIMIT,
  checkPage,
  context,
  dateString,
  number,
  pageHtml,
  rows,
} from "./shared.js";

export async function getOpenOrders(api: ApiClient): Promise<OpenOrder[]> {
  const { accountId, tournamentId, token } = context(await api.getHtml("/trading/orderhistory"));
  const end = new Date();
  end.setDate(end.getDate() + 1);
  const orders: OpenOrder[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < PAGE_LIMIT; index++) {
    const body = new URLSearchParams({
      accountID: accountId,
      pageIndex: String(index),
      pageSize: "100",
      sortField: "CreateDate",
      sortDirection: "DESC",
      status: "Open",
      startDate: "1/1/2000",
      endDate: dateString(end),
    });
    if (tournamentId) body.set("tournamentID", tournamentId);
    if (token) body.set("__RequestVerificationToken", token);
    const { html, total } = await pageHtml(
      await api.post("/trading/getorderlist", body, AJAX_HEADERS),
    );
    checkPage(html, seen);
    const page = parseOrders(html);
    orders.push(...page);
    if (page.length < 100 || (total !== undefined && orders.length >= total)) return orders;
  }
  throw new Error("HTMW orders exceeded the pagination limit.");
}

export function parseOrders(html: string): OpenOrder[] {
  const $ = rows(html);
  const orders: OpenOrder[] = [];
  $("tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 10) return;
    const cancel = $(row).find(".btn-cancel-order");
    const status = cancel.length ? "Open" : $(cells[9]).text().trim();
    if (!status.toLowerCase().includes("open")) return;
    const orderId =
      cancel.attr("data-order-conf") ||
      $(row).find("[data-order-conf]").attr("data-order-conf") ||
      $(cells[8]).text().trim();
    if (!orderId) throw new Error("HTMW returned an open order without an ID.");
    const [orderType, action] = $(cells[1])
      .text()
      .split("-")
      .map((value) => value.trim());
    orders.push({
      orderId,
      symbol: $(cells[2]).text().trim(),
      action: action || "",
      quantity: number($(cells[3]).text()),
      orderType,
      price: number($(cells[4]).text()),
      status,
      date: $(cells[0]).text().trim(),
    });
  });
  return orders;
}

export async function cancelOrder(api: ApiClient, orderId: string): Promise<MutationResult> {
  const { accountId, token } = context(await api.getHtml("/trading/orderhistory"));
  const body = new URLSearchParams({ accountID: accountId, orderConf: orderId });
  if (token) body.set("__RequestVerificationToken", token);
  const response = await api.post("/trading/cancelorder", body, AJAX_HEADERS);
  const text = await response.text();
  if (response.headers.get("content-type")?.includes("json")) {
    const data = JSON.parse(text) as {
      Success?: boolean;
      success?: boolean;
      ErrorMessage?: string;
      Message?: string;
      Html?: string;
    };
    if (data.Success === false || data.success === false)
      return {
        success: false,
        message: data.ErrorMessage || data.Message || "HTMW rejected the cancellation.",
      };
    if (data.Success === true || data.success === true)
      return { success: true, message: data.Message || "Order cancellation accepted." };
    if (data.Html && cheerio.load(data.Html)(".success").length)
      return { success: true, message: "Order cancellation accepted." };
  }
  const $ = cheerio.load(text);
  if ($(".alert-box.success, .callout.success").length)
    return { success: true, message: "Order cancellation accepted." };
  return {
    success: false,
    message: "HTMW did not confirm cancellation. Check get_open_orders before retrying.",
  };
}
