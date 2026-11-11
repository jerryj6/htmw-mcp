# Tools

[Back to README](../README.md)

| Tool                      | What it returns or does                                             | Inputs                                                                              |
| ------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `get_portfolio`           | Account value, cash, buying power, stock positions, and open orders | None                                                                                |
| `get_quote`               | HTMW's quote for a stock                                            | `symbol`                                                                            |
| `search_symbol`           | Matching stock symbols                                              | `query`                                                                             |
| `get_open_orders`         | Pending orders, including their IDs                                 | None                                                                                |
| `get_transaction_history` | Filled transactions and account adjustments                         | `days` (default `30`)                                                               |
| `list_tournaments`        | Contests available to the account                                   | None                                                                                |
| `get_contest_rankings`    | Top five, bottom five, and your rank when identifiable              | `tournamentId`, `rankingType` (both optional)                                       |
| `execute_trade`           | Submit one simulated order                                          | `symbol`, `action`, `quantity`, `orderType`, `confirm`; optional price and duration |
| `cancel_order`            | Cancel one pending order                                            | `orderId`, `confirm`                                                                |

All tools operate on the HTMW account configured for this server. Portfolio, order, and
transaction tools use the account currently selected by the website. This server does
not switch accounts or contests for you.

For rankings, an explicit `tournamentId` takes precedence over `HTMW_TOURNAMENT_ID`,
then automatic discovery. `rankingType` accepts `Overall` (default), `Weekly`, or
`Monthly`. Your rank is omitted if your login name differs from the displayed contest
name. The `asOf` field preserves HTMW's snapshot date when supplied. Rankings can
remain historical after a contest ends. Pagination is bounded to 100 pages per operation and fails explicitly if the
upstream repeats a page or a request fails.

### Place a requested order

`execute_trade` accepts whole shares and `market`, `limit`, or `stop` orders.
`action` accepts `buy`, `sell`, `short`, or `cover`; HTMW's contest rules determine
which actions it allows. Limit orders require `limitPrice`; stop orders require
`stopPrice`. `duration` is `day` (default) or `gtc`.

```json
{
  "symbol": "AAPL",
  "action": "buy",
  "quantity": 5,
  "orderType": "limit",
  "limitPrice": 150,
  "duration": "day",
  "confirm": true
}
```

Set `confirm: true` only after the user requests that specific action. The server obtains
account context and an HTMW quote, asks HTMW to preview the order, and submits it only
if the preview succeeds. A successful submission does not imply that the order has filled.

To cancel an order, use its ID from `get_open_orders`:

```json
{ "orderId": "the_order_id", "confirm": true }
```

The server does not automatically replay POST requests. If a write times out or its
result is uncertain, inspect open orders and transaction history before retrying.
