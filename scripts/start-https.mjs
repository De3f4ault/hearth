import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import "./ensure-env.mjs";
import "./warn-lan-exposure.mjs";

const ROOT = process.cwd();
const CERT_PATH = path.join(ROOT, ".certs", "hearth.pem");
const KEY_PATH = path.join(ROOT, ".certs", "hearth-key.pem");
const PUBLIC_PORT = Number(process.env.PORT ?? 3000);
const INTERNAL_PORT = Number(process.env.HEARTH_INTERNAL_PORT ?? PUBLIC_PORT + 1);
const INTERNAL_HOST = "127.0.0.1";

if (!fs.existsSync(CERT_PATH) || !fs.existsSync(KEY_PATH)) {
  console.error(
    [
      "[ERROR] Missing TLS certificate files:",
      `   - ${CERT_PATH}`,
      `   - ${KEY_PATH}`,
      "Generate them with mkcert first (see README.md).",
    ].join("\n")
  );
  process.exit(1);
}

const tlsOptions = {
  cert: fs.readFileSync(CERT_PATH),
  key: fs.readFileSync(KEY_PATH),
};

const nextBin = path.join(
  ROOT,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "next.cmd" : "next"
);

const nextChild = spawn(
  nextBin,
  ["start", "-H", INTERNAL_HOST, "-p", String(INTERNAL_PORT)],
  {
    cwd: ROOT,
    env: { ...process.env, PORT: String(INTERNAL_PORT) },
    stdio: "inherit",
  }
);

nextChild.on("exit", (code, signal) => {
  if (!shuttingDown) {
    console.error(
      `Next.js server exited unexpectedly (code=${code}, signal=${signal})`
    );
    process.exit(code ?? 1);
  }
});

const server = https.createServer(tlsOptions, (req, res) => {
  const headers = {
    ...req.headers,
    "x-forwarded-proto": "https",
    "x-forwarded-host": req.headers.host ?? "",
    "x-forwarded-for":
      req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "",
  };

  const proxyReq = http.request(
    {
      hostname: INTERNAL_HOST,
      port: INTERNAL_PORT,
      path: req.url,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      const resHeaders = { ...proxyRes.headers };
      const publicHost = req.headers.host;
      if (typeof resHeaders.location === "string" && publicHost) {
        resHeaders.location = resHeaders.location
          .replace(
            new RegExp(`^https?://(localhost|127\\.0\\.0\\.1):${INTERNAL_PORT}`),
            `https://${publicHost}`
          );
      }
      res.writeHead(proxyRes.statusCode ?? 502, resHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on("error", (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end(`Upstream error: ${err.message}`);
  });

  req.pipe(proxyReq);
});

server.on("error", (err) => {
  console.error(`HTTPS proxy error: ${err.message}`);
  if (!nextChild.killed) {
    nextChild.kill("SIGTERM");
  }
  process.exit(1);
});

server.listen(PUBLIC_PORT, "0.0.0.0", () => {
  console.log(
    `\nHearth HTTPS production proxy listening on https://0.0.0.0:${PUBLIC_PORT} -> http://${INTERNAL_HOST}:${INTERNAL_PORT}\n`
  );
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}, shutting down Hearth HTTPS server...`);

  server.close(() => {
    if (!nextChild.killed) {
      nextChild.kill("SIGTERM");
    }
    process.exit(0);
  });

  setTimeout(() => {
    if (!nextChild.killed) {
      nextChild.kill("SIGKILL");
    }
    process.exit(0);
  }, 5000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
