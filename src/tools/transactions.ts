import type { ApiClient } from "../api.js";
import type { Transaction } from "../types.js";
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

export async function getTransactionHistory(api: ApiClient, days = 30): Promise<Transaction[]> {
  const { accountId } = context(await api.getHtml("/accounting/transactionhistory"));
  const start = new Date();
  start.setDate(start.getDate() - days);
  const end = new Date();
  end.setDate(end.getDate() + 1);
  const transactions: Transaction[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < PAGE_LIMIT; index++) {
    const query = new URLSearchParams({
      accountID: accountId,
      pageIndex: String(index),
      pageSize: "100",
      startDate: dateString(start),
      endDate: dateString(end),
      transactionType: "All",
      sortField: "CreateDate",
      sortDirection: "DESC",
    });
    const { html, total } = await pageHtml(
      await api.get(`/accounting/gettransactions?${query}`, AJAX_HEADERS),
    );
    checkPage(html, seen);
    const page = parseTransactions(html);
    transactions.push(...page);
    if (page.length < 100 || (total !== undefined && transactions.length >= total))
      return transactions;
  }
  throw new Error("HTMW transactions exceeded the pagination limit.");
}

export function parseTransactions(html: string): Transaction[] {
  const $ = rows(html);
  const transactions: Transaction[] = [];
  $("tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 7) return;
    const transactionType = $(cells[2]).text().trim();
    const action =
      ["buy", "sell", "short", "cover", "dividend"].find((value) =>
        transactionType.toLowerCase().includes(value),
      ) || "";
    const numeric = (index: number) => {
      const text = $(cells[index]).text().trim();
      return !text || text === "-" ? 0 : number(text);
    };
    transactions.push({
      date: $(cells[1]).text().trim(),
      transactionType,
      symbol: $(cells[4]).text().trim(),
      action,
      quantity: numeric(3),
      price: numeric(5),
      amount: numeric(6),
    });
  });
  return transactions;
}
