const http = require("http");
const { neon } = require("@neondatabase/serverless");

const sql = neon(process.env.DATABASE_URL);
const PORT = process.env.PORT || 10000;

const allowedOrigins = [
  "https://pr.social",
  "https://www.pr.social",
  "https://www.instagram.com"
];

async function initialize() {
  await sql`
    CREATE TABLE IF NOT EXISTS prbot (
      client_id TEXT PRIMARY KEY,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;

  if (allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }

  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Content-Type", "application/json");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === "/") {
      res.writeHead(200);
      return res.end(JSON.stringify({
        name: "PR BOT",
        version: "3.0",
        status: "online"
      }));
    }

    if (url.pathname === "/api/state" && req.method === "GET") {
      const id = url.searchParams.get("id");

      if (!/^[a-f0-9]{32}$/.test(id || "")) {
        res.writeHead(400);
        return res.end(JSON.stringify({ error: "Invalid ID" }));
      }

      const rows = await sql`
        SELECT state FROM prbot
        WHERE client_id = ${id}
      `;

      res.writeHead(200);
      return res.end(JSON.stringify(rows[0]?.state || null));
    }

    if (url.pathname === "/api/state" && req.method === "POST") {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
        if (body.length > 20000) {
          res.writeHead(413);
          return res.end(JSON.stringify({ error: "Too large" }));
        }
      }

      const data = JSON.parse(body);

      if (!/^[a-f0-9]{32}$/.test(data.id || "")) {
        res.writeHead(400);
        return res.end(JSON.stringify({ error: "Invalid ID" }));
      }

      if (!data.state || typeof data.state !== "object" ||
          Array.isArray(data.state)) {
        res.writeHead(400);
        return res.end(JSON.stringify({ error: "Invalid state" }));
      }

      const state = {
        cycle: Math.max(1, Number(data.state.cycle) || 50),
        pause: Math.max(0, Number(data.state.pause) || 0),
        scroll: Math.max(0, Number(data.state.scroll) || 0),
        wait: Math.max(0, Number(data.state.wait) || 0),
        every: Math.max(0, Number(data.state.every) || 0),
        short: Math.max(0, Number(data.state.short) || 0),
        total: Math.max(0, Number(data.state.total) || 0),
        cycles: Math.max(0, Number(data.state.cycles) || 0),
        running: false
      };

      await sql`
        INSERT INTO prbot (client_id, state)
        VALUES (${data.id}, ${JSON.stringify(state)}::jsonb)
        ON CONFLICT (client_id)
        DO UPDATE SET
          state = EXCLUDED.state,
          updated_at = NOW()
      `;

      res.writeHead(200);
      return res.end(JSON.stringify({ success: true }));
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: "Not found" }));

  } catch (error) {
    console.error(error);
    res.writeHead(500);
    res.end(JSON.stringify({ error: "Server error" }));
  }
});

initialize().then(() => {
  server.listen(PORT, "0.0.0.0", () => {
    console.log("PR BOT server online on port " + PORT);
  });
}).catch(error => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
