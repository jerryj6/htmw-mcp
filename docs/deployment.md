# Deployment

[Back to README](../README.md)

HTTP mode supports **stateless Streamable HTTP** and legacy SSE. It requires a bearer
token because every connected client can access the configured simulator account.
This is a single-account server; it does not provide OAuth or separate accounts per client.

Generate a token and add it to `.env` as `MCP_AUTH_TOKEN`:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run serve
```

The server listens on `127.0.0.1:3000` by default. Configure your client with:

| Setting   | Value                                |
| --------- | ------------------------------------ |
| Transport | Streamable HTTP                      |
| URL       | `http://127.0.0.1:3000/mcp`          |
| Header    | `Authorization: Bearer <your-token>` |

For a deployed instance, use its HTTPS URL, such as `https://YOUR-SERVICE.onrender.com/mcp`.
Your client must support custom authorization headers. Legacy SSE clients connect to
`/sse`; the former `GET /mcp` endpoint also remains available. SSE messages go to
`POST /messages?sessionId=...`, with the same bearer header on every request.

`GET /health` returns server status and version without logging in to HTMW. It checks
process availability, not upstream account connectivity. `GET /` returns connection
metadata. Neither endpoint exposes account data.

### Configuration

| Variable              | Purpose                               | Default                    |
| --------------------- | ------------------------------------- | -------------------------- |
| `HTMW_USERNAME`       | HTMW login name                       | Required                   |
| `HTMW_PASSWORD`       | HTMW password                         | Required                   |
| `HTMW_TOURNAMENT_ID`  | Default contest for rankings only     | Auto-discovered            |
| `MCP_AUTH_TOKEN`      | Bearer token, at least 32 characters  | Required in HTTP mode      |
| `HOST`                | HTTP bind address                     | `127.0.0.1`                |
| `PORT`                | HTTP port                             | `3000`                     |
| `MCP_ALLOWED_ORIGINS` | Comma-separated exact browser origins | No browser origins allowed |

Requests without an `Origin` header are accepted after bearer authentication. Browser
origins must be explicitly allowed. Use `HOST=0.0.0.0` on a cloud host, and HTTPS for
remote access.

### Deploy on Render

The included [`render.yaml`](../render.yaml) defines a free Node web service with a health
check. Use the README deploy button or connect this repository in Render, supply your HTMW credentials, and let the
Blueprint generate `MCP_AUTH_TOKEN`. Retrieve that token from the service's environment
settings for your client.

For an existing service, configure:

```text
Build:  npm ci --ignore-scripts && npm run build
Start:  npm run serve
Health: /health
```

Set `NODE_VERSION=22`, `HOST=0.0.0.0`, and the three required credential/token variables.
There is no database to provision or migrate. An idle free instance may need time to wake
before an MCP connection succeeds. The Blueprint disables automatic deploys; use Manual Deploy in Render when you choose to update.

The deploy button creates a service in your own Render account. It does not publish your HTMW credentials or give other repository users access to your simulator account.

## Docker Compose

You need Docker with Compose v2. From the repository root:

```sh
cp .env.example .env
```

Edit `.env` and set `HTMW_USERNAME`, `HTMW_PASSWORD`, and `MCP_AUTH_TOKEN`. Generate the token with the command above; uncomment the `MCP_AUTH_TOKEN` line and replace the placeholder. Then run:

```sh
docker compose up --build -d
docker compose ps
curl --fail http://127.0.0.1:3000/health
```

Connect to `http://127.0.0.1:3000/mcp` using the bearer token. Compose binds the host port to loopback. For remote hosting, put an HTTPS reverse proxy in front of it; route `/mcp`, `/sse`, `/messages`, and `/health` to port 3000. The image runs as the unprivileged `node` user, and only package files and source files enter the build context. Credentials are passed at runtime.

To update or stop:

```sh
git pull --ff-only
docker compose up --build -d
docker compose down
```

For stdio in Docker, build the image and override the entry point's arguments:

```sh
docker build -t htmw-mcp .
docker run --rm -i --env-file .env htmw-mcp node dist/index.js
```

Use `-i` without `-t` so the stdio MCP stream stays intact.

## Verify your deployment

`/health` confirms that the process is running; it does not log into HTMW. After a Node installation, you can also check the HTTP authentication and MCP tool registry:

```sh
MCP_BASE_URL=https://YOUR-SERVICE.onrender.com MCP_AUTH_TOKEN=YOUR_TOKEN npm run smoke:http
```

For a local server, omit `MCP_BASE_URL`. Supply your actual token through your shell environment. The check does not call any HTMW tools, place orders, or validate your simulator credentials. Finally, ask your MCP client to show your portfolio to verify account connectivity.

## Troubleshooting

- **Build fails:** use Node.js 22 or newer and install from the committed lockfile with `npm ci --ignore-scripts`.
- **Service never becomes healthy:** use `npm run serve`, set `HOST=0.0.0.0` on a cloud host, and set all three required credential/token variables. The server respects the host's `PORT`.
- **Login failure:** verify the account on HTMW; failed login attempts have a ten-second cooldown.
- **Missing or historical data:** HTMW controls quote delays and contest snapshots. Rankings can remain historical after a contest ends.
- **Unexpected HTML or missing account context:** this integration uses HTMW's website endpoints rather than a documented public API. Website changes may require a parser update; report the error without including your credentials, token, or cookies.
- **An order times out:** inspect open orders and transaction history before retrying. The server does not automatically replay POST requests.

Provider references: [Render deploy buttons](https://render.com/docs/deploy-to-render) and [Docker's Node.js guide](https://docs.docker.com/guides/nodejs/).
