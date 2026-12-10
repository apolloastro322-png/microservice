// test/scenarios.test.js
// Uji skenario: menjalankan gateway sungguhan sebagai proses anak, lengkap
// dengan stubs dan chaos. Setiap uji mendapat gateway baru (lihat
// beforeEach/afterEach) supaya keadaan breaker dan cadangan tidak terbawa
// dari uji sebelumnya.
//
// Port: gateway 18080, stubs 4000/4002, chaos 4100/4102.
// Angka waktu diperkecil lewat environment variable supaya selesai cepat.

import { before, after, beforeEach, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const gatewayDir = resolve(here, "..");

const GATEWAY_PORT = 18080;
const PRODUCT_STUB_PORT = 4000;
const REVIEW_STUB_PORT = 4002;
const PRODUCT_CHAOS_PORT = 4100;
const REVIEW_CHAOS_PORT = 4102;
const GATEWAY_URL = `http://localhost:${GATEWAY_PORT}`;

// Kredensial dari gateway/users.js: username + password "rahasia123".
// budi = customer biasa, admin = admin.
const CUSTOMER = { username: "budi", password: "rahasia123" };
const ADMIN = { username: "admin", password: "rahasia123" };

const children = [];
let gateway = null;

function spawnChild(args, options = {}) {
  const child = spawn(process.execPath, args, { stdio: "ignore", ...options });
  children.push(child);
  return child;
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return resolve();
    const force = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // sudah mati
      }
    }, 3000);
    child.once("exit", () => {
      clearTimeout(force);
      resolve();
    });
    try {
      child.kill("SIGTERM");
    } catch {
      clearTimeout(force);
      resolve();
    }
  });
}

function waitForPort(port, { timeoutMs = 10000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = connect({ port, host: "127.0.0.1" });
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(new Error(`Port ${port} tidak terbuka dalam ${timeoutMs} ms`));
        } else {
          setTimeout(attempt, 50);
        }
      });
    };
    attempt();
  });
}

function startGateway() {
  const child = spawnChild(["index.js"], {
    cwd: gatewayDir,
    env: {
      ...process.env,
      PORT: String(GATEWAY_PORT),
      JWT_SECRET: "test-secret",
      PRODUCT_URL: `http://localhost:${PRODUCT_CHAOS_PORT}`,
      REVIEW_URL: `http://localhost:${REVIEW_CHAOS_PORT}`,
      CART_URL: "http://localhost:3999",
      ORDER_URL: "http://localhost:3999",
      // Timing diperkecil supaya uji selesai dalam hitungan detik.
      PROXY_TIMEOUT_MS: "600",
      UPSTREAM_TIMEOUT_MS: "200",
      UPSTREAM_RETRIES: "2",
      RETRY_BASE_MS: "20",
      RETRY_CAP_MS: "60",
      REQUEST_BUDGET_MS: "700",
      BREAKER_THRESHOLD: "3",
      BREAKER_RESET_MS: "700",
      STALE_MAX_MS: "600000",
    },
  });
  return child;
}

// ---- helper HTTP --------------------------------------------------------

async function api(method, path, { token, body } = {}) {
  const started = Date.now();
  const res = await fetch(GATEWAY_URL + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: res.status, headers: res.headers, body: parsed, text, elapsedMs: Date.now() - started };
}

const get = (path, token) => api("GET", path, { token });

async function login(credentials) {
  const res = await api("POST", "/auth/login", { body: credentials });
  assert.equal(res.status, 200, `login ${credentials.username}: ${res.text}`);
  return res.body.data.token;
}

async function chaosSet(port, config) {
  const res = await fetch(`http://localhost:${port}/chaos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  return res.json();
}

async function chaosConfig(port) {
  const res = await fetch(`http://localhost:${port}/chaos`);
  return res.json();
}

const productChaos = {
  set: (config) => chaosSet(PRODUCT_CHAOS_PORT, config),
  hits: async () => (await chaosConfig(PRODUCT_CHAOS_PORT)).hits,
};
const reviewChaos = {
  set: (config) => chaosSet(REVIEW_CHAOS_PORT, config),
  hits: async () => (await chaosConfig(REVIEW_CHAOS_PORT)).hits,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Nama breaker di /health/circuits bergantung pada gateway lane; cari yang
// menyebut product supaya uji tidak patah hanya karena soal nama.
function productBreaker(circuits) {
  return (
    circuits.find((c) => /product/i.test(c.name)) ??
    circuits.find((c) => c.name === "product") ??
    null
  );
}

function breakerByName(circuits, pattern) {
  return circuits.find((c) => pattern.test(c.name)) ?? null;
}

// ---- lifecycle ----------------------------------------------------------

before(async () => {
  spawnChild(["tools/stubs.js"], {
    cwd: gatewayDir,
    env: {
      ...process.env,
      PRODUCT_PORT: String(PRODUCT_STUB_PORT),
      REVIEW_PORT: String(REVIEW_STUB_PORT),
    },
  });
  spawnChild(["tools/chaos.js", "--target", `http://localhost:${PRODUCT_STUB_PORT}`, "--port", String(PRODUCT_CHAOS_PORT)], {
    cwd: gatewayDir,
  });
  spawnChild(["tools/chaos.js", "--target", `http://localhost:${REVIEW_STUB_PORT}`, "--port", String(REVIEW_CHAOS_PORT)], {
    cwd: gatewayDir,
  });
  await Promise.all([
    waitForPort(PRODUCT_STUB_PORT),
    waitForPort(REVIEW_STUB_PORT),
    waitForPort(PRODUCT_CHAOS_PORT),
    waitForPort(REVIEW_CHAOS_PORT),
  ]);
});

after(async () => {
  await stopChild(gateway);
  gateway = null;
  for (const child of children) await stopChild(child);
});

beforeEach(async () => {
  await productChaos.set({ mode: "ok", delayMs: 0, status: 503, retryAfter: null, rate: 0.5, count: 2 });
  await reviewChaos.set({ mode: "ok", delayMs: 0, status: 503, retryAfter: null, rate: 0.5, count: 2 });
  gateway = startGateway();
  await waitForPort(GATEWAY_PORT);
});

afterEach(async () => {
  await stopChild(gateway);
  gateway = null;
});

// ---- skenario -----------------------------------------------------------

describe("skenario /catalog", () => {
  it("happy path: produk + rating dari service, meta tidak stale dan tidak degraded", async () => {
    const res = await get("/catalog");
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.length, 3);

    const [p1, p2, p3] = res.body.data;
    assert.equal(p1.id, 1);
    assert.equal(p1.name, "Kopi Arabika 250g");
    assert.equal(p1.price, "45000.00");
    assert.deepEqual(p1.rating, { average_rating: 4.5, total_reviews: 2 });
    assert.deepEqual(p2.rating, { average_rating: 5, total_reviews: 1 });
    assert.deepEqual(p3.rating, { average_rating: 0, total_reviews: 0 });

    assert.equal(res.body.meta.stale, false);
    assert.deepEqual(res.body.meta.degraded, []);
  });

  it("review-service lambat: katalog tetap 200 dengan rating null dan degraded", async () => {
    await reviewChaos.set({ mode: "slow", delayMs: 3000 });

    const res = await get("/catalog");
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.length, 3);
    assert.ok(res.body.data.every((p) => p.rating === null));
    assert.deepEqual(res.body.meta.degraded, ["review-service"]);
    assert.equal(res.body.meta.stale, false);
    // Anggaran request (700 ms) memotong jauh sebelum slow 3000 ms selesai.
    assert.ok(res.elapsedMs < 2500, `terlalu lambat: ${res.elapsedMs} ms`);
  });

  it("product failFirst: katalog berhasil setelah retry", async () => {
    await productChaos.set({ mode: "failFirst", count: 1, status: 503 });

    const res = await get("/catalog");
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.length, 3);
    assert.equal(res.body.meta.stale, false);
    // Request pertama gagal di chaos, percobaan berikutnya diteruskan.
    assert.ok((await productChaos.hits()) >= 2);
  });

  it("product drop: 502, lalu breaker membuka dan menolak tanpa menyentuh service", async () => {
    await productChaos.set({ mode: "drop" });

    // Satu panggilan /catalog mencoba 3 kali (1 + retries 2) = ambang breaker.
    const first = await get("/catalog");
    assert.equal(first.status, 502, first.text);
    assert.equal(await productChaos.hits(), 3);

    const res = await get("/catalog");
    assert.equal(res.status, 503, res.text);
    assert.ok(Number(res.headers.get("retry-after")) >= 1);

    for (let i = 0; i < 3; i++) await get("/catalog");
    assert.equal(await productChaos.hits(), 3); // service tidak disentuh lagi
  });

  it("stale fallback: katalog lama tetap disajikan saat product-service mati", async () => {
    const healthy = await get("/catalog");
    assert.equal(healthy.status, 200, healthy.text);
    assert.equal(healthy.body.meta.stale, false);

    await productChaos.set({ mode: "drop" });
    const res = await get("/catalog");
    assert.equal(res.status, 200, res.text);
    assert.equal(res.headers.get("x-cache"), "stale");
    assert.equal(res.body.meta.stale, true);
    assert.equal(res.body.data.length, 3);
    assert.equal(res.body.data[0].id, 1);
  });
});

describe("skenario proxy /products", () => {
  it("terbuka setelah gagal berturut-turut, lalu menolak tanpa menyentuh service", async () => {
    await productChaos.set({ mode: "drop" });

    // Jalur proxy tidak retry: 1 hit per request; ambang breaker = 3.
    for (let i = 0; i < 3; i++) {
      assert.equal((await get("/products/1")).status, 502);
    }
    assert.equal(await productChaos.hits(), 3);

    const res = await get("/products/1");
    assert.equal(res.status, 503, res.text);
    assert.ok(Number(res.headers.get("retry-after")) >= 1);
    assert.match(res.body.message, /sedang tidak tersedia/);

    for (let i = 0; i < 5; i++) await get("/products/1");
    assert.equal(await productChaos.hits(), 3); // service tidak disentuh lagi
  });

  it("404 dari product-service tidak membuka breaker", async () => {
    for (let i = 0; i < 5; i++) {
      assert.equal((await get("/products/999")).status, 404);
    }
    assert.equal(await productChaos.hits(), 5); // setiap request tetap diteruskan

    const ok = await get("/products/1");
    assert.equal(ok.status, 200, ok.text);

    const token = await login(ADMIN);
    const circuits = await get("/health/circuits", token);
    assert.equal(circuits.status, 200, circuits.text);
    const breaker = productBreaker(circuits.body.data);
    assert.ok(breaker, `breaker product tidak ada di ${JSON.stringify(circuits.body.data)}`);
    assert.equal(breaker.state, "closed");
  });

  it("timeout: chaos slow di jalur proxy dijawab 504 dalam batas proxy timeout", async () => {
    await productChaos.set({ mode: "slow", delayMs: 5000 });

    const res = await get("/products/1");
    assert.equal(res.status, 504, res.text);
    assert.ok(res.elapsedMs < 2500, `terlalu lambat: ${res.elapsedMs} ms`);
    assert.ok(res.elapsedMs >= 300, `terlalu cepat untuk timeout 600 ms: ${res.elapsedMs} ms`);
  });

  it("recovery: setelah BREAKER_RESET_MS, probe berhasil dan breaker tertutup", async () => {
    await productChaos.set({ mode: "drop" });
    for (let i = 0; i < 3; i++) {
      assert.equal((await get("/products/1")).status, 502);
    }
    assert.equal((await get("/products/1")).status, 503);

    await productChaos.set({ mode: "ok" });
    await sleep(800); // BREAKER_RESET_MS = 700

    const probe = await get("/products/1");
    assert.equal(probe.status, 200, probe.text);
    assert.equal(probe.body.data.id, 1);

    const token = await login(ADMIN);
    const circuits = await get("/health/circuits", token);
    assert.equal(circuits.status, 200, circuits.text);
    const breaker = productBreaker(circuits.body.data);
    assert.ok(breaker, `breaker product tidak ada di ${JSON.stringify(circuits.body.data)}`);
    assert.equal(breaker.state, "closed");
  });
});

describe("skenario /health/circuits", () => {
  it("anonim 401, user biasa 403, admin 200 dengan semua breaker", async () => {
    const anon = await get("/health/circuits");
    assert.equal(anon.status, 401, anon.text);

    const customerToken = await login(CUSTOMER);
    const customer = await get("/health/circuits", customerToken);
    assert.equal(customer.status, 403, customer.text);

    const adminToken = await login(ADMIN);
    const admin = await get("/health/circuits", adminToken);
    assert.equal(admin.status, 200, admin.text);
    assert.ok(Array.isArray(admin.body.data));
    assert.equal(admin.body.data.length, 4);
    for (const breaker of admin.body.data) {
      assert.equal(typeof breaker.name, "string");
      assert.equal(typeof breaker.state, "string");
      assert.equal(typeof breaker.failures, "number");
      assert.equal(typeof breaker.retryAfterMs, "number");
    }
    assert.ok(productBreaker(admin.body.data), "breaker product-service harus terdaftar");
  });
});

describe("skenario tambahan Bab 4–6", () => {
  it("half-open di /catalog: tepat satu probe rating yang berhasil, dua lainnya null", async () => {
    // Bab 6 Langkah 4: setelah resetMs lewat, breaker review setengah terbuka
    // dan hanya satu request probe yang boleh lewat. Karena /catalog memuat
    // rating secara paralel (Promise.all), satu panggilan katalog hanya
    // menghasilkan tepat satu produk berating.
    await reviewChaos.set({ mode: "fail", status: 503 });
    const token = await login(ADMIN);

    let reviewState = null;
    for (let i = 0; i < 3 && reviewState !== "open"; i++) {
      const res = await get("/catalog");
      assert.equal(res.status, 200, res.text);
      assert.ok(res.body.data.every((p) => p.rating === null));
      assert.deepEqual(res.body.meta.degraded, ["review-service"]);

      const circuits = await get("/health/circuits", token);
      assert.equal(circuits.status, 200, circuits.text);
      reviewState = breakerByName(circuits.body.data, /review/i)?.state;
    }
    assert.equal(reviewState, "open");

    await reviewChaos.set({ mode: "ok" });
    await sleep(900); // BREAKER_RESET_MS = 700 di harness

    const hitsBefore = await reviewChaos.hits();
    const probe = await get("/catalog");
    assert.equal(probe.status, 200, probe.text);
    assert.equal(probe.body.data.filter((p) => p.rating !== null).length, 1, probe.text);
    assert.equal(probe.body.data.filter((p) => p.rating === null).length, 2);
    assert.deepEqual(probe.body.meta.degraded, ["review-service"]);
    // Hanya probe yang menyentuh review-service.
    assert.equal((await reviewChaos.hits()) - hitsBefore, 1);

    const again = await get("/catalog");
    assert.equal(again.status, 200, again.text);
    assert.ok(again.body.data.every((p) => p.rating !== null));
    assert.deepEqual(again.body.meta.degraded, []);
  });

  it("Retry-After dari service menghentikan retry lebih awal (budget habis)", async () => {
    // Bab 4: Retry-After 1 detik (1000 ms) melebihi sisa anggaran request
    // (700 ms), jadi retry berhenti setelah percobaan pertama.
    await productChaos.set({ mode: "fail", status: 503, retryAfter: 1 });

    const res = await get("/catalog");
    assert.equal(res.status, 502, res.text);
    assert.equal(await productChaos.hits(), 1);
    assert.ok(res.elapsedMs < 600, `terlalu lambat: ${res.elapsedMs} ms`);
  });

  it("status 400 tidak di-retry dan tidak membuka breaker", async () => {
    await productChaos.set({ mode: "fail", status: 400 });

    for (let i = 1; i <= 3; i++) {
      const res = await get("/catalog");
      // 400 bukan kegagalan service: tidak dihitung breaker, jadi tetap 502
      // (bukan 503 circuit terbuka) dan tidak ada percobaan ulang.
      assert.equal(res.status, 502, res.text);
      assert.equal(await productChaos.hits(), i);
    }
    assert.equal(await productChaos.hits(), 3);
  });

  it("proxy tidak retry POST: upstream 503 diteruskan apa adanya", async () => {
    // Bab 4: retry hanya membungkus panggilan GET upstream milik gateway.
    // Jalur proxy meneruskan POST satu kali; proxy.js hanya mencatat hasil
    // ke breaker (proxyRes) tanpa mengubah jawaban, jadi 503 dari upstream
    // sampai ke client apa adanya — bukan 502 dari sendFailure (itu hanya
    // untuk error transport proxy / circuit terbuka).
    const token = await login(ADMIN);
    await productChaos.set({ mode: "fail", status: 503 });

    const res = await api("POST", "/products", {
      token,
      body: { name: "Produk Uji", price: "1000.00", description: "uji", stock: 1 },
    });
    assert.equal(res.status, 503, res.text);
    // Badan jawaban adalah badan dari chaos/upstream, bukti diteruskan apa adanya.
    assert.equal(res.body.message, "Kegagalan buatan dari chaos");
    assert.equal(await productChaos.hits(), 1);
  });
});
