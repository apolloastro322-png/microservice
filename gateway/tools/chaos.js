// tools/chaos.js
// Proxy perusak untuk latihan: duduk di depan service asli dan mengubah
// perilakunya sesuai mode yang diatur lewat POST /chaos.
//
//   node tools/chaos.js --target http://localhost:3000 --port 3100
//   curl -X POST http://localhost:3100/chaos -H "Content-Type: application/json" \
//     -d '{"mode":"slow","delayMs":3000}'
//   curl http://localhost:3100/chaos        // lihat mode sekarang + hits
//
// Mode: ok | slow | fail | drop | flaky | failFirst

import http from "node:http";
import { pathToFileURL } from "node:url";

const defaults = {
  mode: "ok",
  delayMs: 0,
  status: 503,
  retryAfter: null,
  rate: 0.5,
  count: 2,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function sendJson(res, status, body) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export function createChaos({ target, port }) {
  let state = { ...defaults };
  let hits = 0;
  let failed = 0;

  async function control(req, res) {
    if (req.method === "POST") {
      try {
        const next = JSON.parse((await readBody(req)).toString() || "{}");
        state = { ...state, ...next };
      } catch {
        return sendJson(res, 400, { message: "Body POST /chaos harus JSON valid" });
      }
      hits = 0;
      failed = 0;
    }
    sendJson(res, 200, { ...state, hits });
  }

  async function forward(req, res) {
    const body = await readBody(req);
    const headers = { ...req.headers };
    for (const name of ["host", "connection", "content-length", "transfer-encoding"]) {
      delete headers[name];
    }

    try {
      const upstream = await fetch(target + req.url, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
      });
      const payload = Buffer.from(await upstream.arrayBuffer());
      if (res.destroyed || res.writableEnded) return;
      const out = Object.fromEntries(upstream.headers);
      for (const name of ["content-encoding", "content-length", "transfer-encoding", "connection"]) {
        delete out[name];
      }
      res.writeHead(upstream.status, out);
      res.end(payload);
    } catch {
      sendJson(res, 502, { message: "Chaos tidak bisa menghubungi service asli" });
    }
  }

  function fail(res) {
    failed++;
    const headers = { "Content-Type": "application/json" };
    if (state.retryAfter !== null && state.retryAfter !== undefined) {
      headers["Retry-After"] = String(state.retryAfter);
    }
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(state.status, headers);
    res.end(JSON.stringify({ message: "Kegagalan buatan dari chaos" }));
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.url.startsWith("/chaos")) return await control(req, res);

      hits++;
      switch (state.mode) {
        case "slow":
          await sleep(state.delayMs);
          if (res.destroyed) return;
          return await forward(req, res);
        case "fail":
          return fail(res);
        case "drop":
          return req.socket.destroy();
        case "flaky":
          return Math.random() < state.rate ? fail(res) : await forward(req, res);
        case "failFirst":
          return failed < state.count ? fail(res) : await forward(req, res);
        default:
          return await forward(req, res);
      }
    } catch {
      sendJson(res, 502, { message: "Chaos mengalami kesalahan" });
    }
  });

  return {
    server,
    start: () =>
      new Promise((resolve) => {
        server.listen(port, () => resolve(server));
      }),
    stop: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
    set: (next) => {
      state = { ...state, ...next };
      hits = 0;
      failed = 0;
    },
    hits: () => hits,
  };
}

// Alias yang lebih eksplisit untuk pemakai di kode uji.
export function createChaosServer(options) {
  return createChaos(options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? fallback : process.argv[index + 1];
  };
  const target = arg("target", process.env.CHAOS_TARGET ?? "http://localhost:3000");
  const port = Number(arg("port", process.env.CHAOS_PORT ?? 3100));
  await createChaos({ target, port }).start();
  console.log(`Chaos di http://localhost:${port}, meneruskan ke ${target}`);
}
