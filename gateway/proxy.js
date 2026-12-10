// proxy.js
// Meneruskan request ke satu service, dengan batas waktu dan jawaban error yang rapi.
import { Router } from "express";
import { createProxyMiddleware } from "http-proxy-middleware";
import { config } from "./config.js";
import { CircuitOpenError, UpstreamError, sendFailure } from "./failures.js";
import { upstreams } from "./upstream.js";

export function serviceProxy({ path, service, forwardIdentity }) {
  const { name, url } = config.services[service];
  const { breaker } = upstreams[service];

  // Mencatat hasil request ke breaker. Hanya yang pertama dihitung.
  function settle(req, ok) {
    if (req.circuitSettled) return;
    req.circuitSettled = true;
    if (ok) breaker.recordSuccess();
    else breaker.recordFailure();
  }

  function clearDeadline(req) {
    if (req.proxyDeadlineTimer) {
      clearTimeout(req.proxyDeadlineTimer);
      req.proxyDeadlineTimer = null;
    }
  }

  // Pintu masuk: kalau circuit sedang terbuka, tolak sebelum menyentuh service.
  function guard(req, res, next) {
    if (!breaker.tryAcquire()) {
      return sendFailure(
        res,
        new CircuitOpenError(name, breaker.snapshot().retryAfterMs),
      );
    }
    // Client memutus koneksi sebelum ada hasil: kembalikan jatah percobaan.
    res.on("close", () => {
      clearDeadline(req);
      if (!req.circuitSettled) breaker.release();
    });
    next();
  }

  const proxy = createProxyMiddleware({
    target: url,
    changeOrigin: true,
    pathFilter: path,
    proxyTimeout: config.proxyTimeoutMs, // batas diam menunggu jawaban dari service
    on: {
      proxyReq: (proxyReq, req, res) => {
        forwardIdentity(proxyReq, req);

        // proxyTimeout adalah batas diam SETELAH socket tersambung, jadi ia
        // tidak menjangkau fase DNS/connect sebelum socket ada (misalnya
        // container service berhenti dan DNS Docker lama menjawab). Pasang
        // deadline keseluruhan untuk fase sebelum respons pertama: kalau
        // lewat, hancurkan request dengan ECONNRESET agar handler error di
        // bawah menghitungnya sebagai timeout (504), bukan menggantung
        // sampai timeout browser/client yang lebih dulu habis.
        clearDeadline(req);
        req.proxyDeadlineTimer = setTimeout(() => {
          req.proxyDeadlineTimer = null;
          if (proxyReq.destroyed || res.headersSent) return;
          const error = new Error(
            `${name} tidak menjawab dalam ${config.proxyTimeoutMs}ms`,
          );
          error.code = "ECONNRESET";
          proxyReq.destroy(error);
        }, config.proxyTimeoutMs);
        req.proxyDeadlineTimer.unref?.();
      },

      // Service menjawab. Status 5xx dihitung gagal, selain itu dianggap sehat.
      // Respons sudah mulai mengalir: deadline pra-respons tidak berlaku lagi,
      // selanjutnya batas diam proxyTimeout yang mengatur.
      proxyRes: (proxyRes, req) => {
        clearDeadline(req);
        settle(req, proxyRes.statusCode < 500);
      },

      error: (error, req, res) => {
        clearDeadline(req);
        // Saat timeout, http-proxy memutus koneksi sehingga errornya ECONNRESET.
        // Bedakan dari reset sungguhan lewat lamanya menunggu.
        const waited = Date.now() - req.startedAt;
        const timeout =
          error.code === "ECONNRESET" &&
          waited >= config.proxyTimeoutMs - 50;
        const failure = new UpstreamError(
          `${name} ${error.code ?? error.message}`,
          {
            service: name,
            code: timeout ? "TIMEOUT" : "NETWORK",
          },
        );
        settle(req, false);
        sendFailure(res, failure);
      },
    },
  });

  const router = Router();
  router.use(path, (req, res, next) => {
    req.startedAt = Date.now();
    next();
  });
  router.use(path, guard);
  router.use(proxy);
  return router;
}
