import "./env.js";
import { pathToFileURL } from "node:url";
import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response, type NextFunction } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { AuthManager } from "./auth.js";
import { ApiClient } from "./api.js";
import { readConfig, readHttpConfig, SERVER_INFO } from "./config.js";
import { createMcpServer } from "./mcp.js";

export function createHttpApp(api: ApiClient, config: ReturnType<typeof readHttpConfig>) {
  const app = express();
  const sessions = new Map<string, SSEServerTransport>();
  app.disable("x-powered-by");
  app.get("/health", (_req, res) => res.json({ status: "ok", ...SERVER_INFO }));
  app.get("/", (_req, res) =>
    res.json({ ...SERVER_INFO, transport: "MCP", endpoint: "/mcp", legacySse: "/sse" }),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.get("origin");
    if (origin && !config.allowedOrigins.includes(origin)) {
      res.status(403).json({ error: "Origin is not allowed." });
      return;
    }
    const supplied = Buffer.from(req.get("authorization") || "");
    const expected = Buffer.from(`Bearer ${config.token}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res
        .set("WWW-Authenticate", 'Bearer realm="htmw-mcp"')
        .status(401)
        .json({ error: "Bearer token required." });
      return;
    }
    next();
  });
  app.use(express.json({ limit: "64kb" }));

  app.post("/mcp", async (req, res) => {
    const server = createMcpServer(api);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void server.close().catch(() => undefined);
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Preserve legacy GET /mcp clients; new clients use stateless POST /mcp.
  const connectSse = async (_req: Request, res: Response) => {
    if (sessions.size >= 100) {
      res.status(503).json({ error: "Too many SSE sessions." });
      return;
    }
    const server = createMcpServer(api);
    const transport = new SSEServerTransport("/messages", res);
    sessions.set(transport.sessionId, transport);
    res.on("close", () => {
      sessions.delete(transport.sessionId);
      void server.close().catch(() => undefined);
    });
    await server.connect(transport);
  };
  app.get("/mcp", connectSse);
  app.get("/sse", connectSse);
  app.post("/messages", async (req, res) => {
    const id = typeof req.query.sessionId === "string" ? req.query.sessionId : "";
    const transport = sessions.get(id);
    if (!transport) {
      res.status(404).json({ error: "Unknown SSE session." });
      return;
    }
    await transport.handlePostMessage(req, res, req.body);
  });
  app.delete("/mcp", (_req, res) => {
    res.status(405).set("Allow", "GET, POST").end();
  });
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    const status =
      error && typeof error === "object" && "status" in error ? Number(error.status) : 500;
    res
      .status(status >= 400 && status <= 599 ? status : 500)
      .json({ error: "Invalid MCP request or transport failure." });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = readHttpConfig();
    const api = new ApiClient(new AuthManager(readConfig()));
    const http = createHttpApp(api, config).listen(config.port, config.host, () => {
      console.error(`HTMW MCP listening on ${config.host}:${config.port}.`);
    });
    http.on("error", (error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
    const close = () => {
      http.close(() => process.exit(0));
      http.closeAllConnections();
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Failed to start HTTP server.");
    process.exitCode = 1;
  }
}
