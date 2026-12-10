// tools/stubs.js
// Product-service dan review-service palsu dengan data tetap, untuk berlatih
// dan menguji tanpa MySQL dan MongoDB. Bentuk jawabannya sama dengan service asli.
//
//   node tools/stubs.js                              (product di 3000, review di 3002)
//   node tools/stubs.js --product-port 4000 --review-port 4002
//   STUB_PRODUCT_PORT=4000 STUB_REVIEW_PORT=4002 node tools/stubs.js

import http from "node:http";
import { pathToFileURL } from "node:url";

// Bentuk sama dengan product-service asli: price adalah string desimal.
const stamp = "2026-10-28T14:58:25.000Z";
export const products = [
  {
    id: 1,
    name: "Keyboard Mekanikal",
    price: "500000.00",
    description: "Keyboard mekanikal switch blue",
    stock: 25,
    image: null,
    created_at: stamp,
    updated_at: stamp,
  },
  {
    id: 2,
    name: "Mouse Wireless",
    price: "350000.00",
    description: "Mouse wireless tanpa kabel",
    stock: 40,
    image: null,
    created_at: stamp,
    updated_at: stamp,
  },
  {
    id: 3,
    name: "Headset",
    price: "800000.00",
    description: "Headset over-ear",
    stock: 15,
    image: null,
    created_at: stamp,
    updated_at: stamp,
  },
];

function makeReviews(productId, ratings) {
  return ratings.map((rating, index) => ({
    id: `r${productId}-${index + 1}`,
    product_id: productId,
    user_id: (index % 2) + 1,
    rating,
    comment: "",
    created_at: "2026-11-01T08:00:00Z",
    updated_at: "2026-11-01T08:00:00Z",
  }));
}

// Rating sengaja berbeda per produk supaya uji katalog bisa membedakannya:
// produk 1 rata-rata 4.5 dari 12 review, produk 2 rata-rata 4.0 dari 7,
// produk 3 belum punya review (0/0).
export const reviews = {
  1: makeReviews(1, [5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4]),
  2: makeReviews(2, [5, 5, 4, 4, 4, 3, 3]),
  3: [],
};

const summarize = (list) => ({
  average_rating: list.length
    ? list.reduce((sum, item) => sum + item.rating, 0) / list.length
    : 0,
  total_reviews: list.length,
});

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function productService(req, res) {
  const { pathname } = new URL(req.url, "http://stub");

  if (pathname === "/health") {
    if (req.method !== "GET") return json(res, 405, { message: "Method tidak didukung stub" });
    return json(res, 200, { message: "Berhasil", data: { status: "ok", service: "product-service" } });
  }
  if (req.method !== "GET") return json(res, 405, { message: "Method tidak didukung stub" });
  if (pathname === "/products") return json(res, 200, { message: "Berhasil", data: products });

  const found = /^\/products\/(\d+)$/.exec(pathname);
  if (!found) return json(res, 404, { message: "Rute tidak ditemukan" });
  const product = products.find((item) => item.id === Number(found[1]));
  return product
    ? json(res, 200, { message: "Berhasil", data: product })
    : json(res, 404, { message: "Produk tidak ditemukan" });
}

function reviewService(req, res) {
  const { pathname } = new URL(req.url, "http://stub");

  if (pathname === "/health") {
    if (req.method !== "GET") return json(res, 405, { message: "Method tidak didukung stub" });
    return json(res, 200, { message: "Berhasil", data: { status: "ok", service: "review-service" } });
  }

  const found = /^\/reviews\/product\/(\d+)$/.exec(pathname);
  if (req.method !== "GET" || !found) return json(res, 404, { message: "Rute tidak ditemukan" });
  const productId = Number(found[1]);
  const list = reviews[productId] ?? [];
  return json(res, 200, {
    message: "Berhasil",
    data: { product_id: productId, summary: summarize(list), reviews: list },
  });
}

export function startStubs({ productPort = 3000, reviewPort = 3002 } = {}) {
  const productServer = http.createServer(productService);
  const reviewServer = http.createServer(reviewService);
  const servers = [productServer, reviewServer];
  for (const [server, port] of [
    [productServer, productPort],
    [reviewServer, reviewPort],
  ]) {
    server.listen(port);
  }
  return {
    productServer,
    reviewServer,
    servers,
    stop: () =>
      Promise.all(
        servers.map(
          (server) =>
            new Promise((resolve) => {
              server.closeAllConnections();
              server.close(() => resolve());
            }),
        ),
      ),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? fallback : process.argv[index + 1];
  };
  const productPort = Number(
    arg(
      "product-port",
      process.env.STUB_PRODUCT_PORT ?? process.env.PRODUCT_PORT ?? 3000,
    ),
  );
  const reviewPort = Number(
    arg(
      "review-port",
      process.env.STUB_REVIEW_PORT ?? process.env.REVIEW_PORT ?? 3002,
    ),
  );
  startStubs({ productPort, reviewPort });
  console.log(`Stub product di :${productPort}, stub review di :${reviewPort}`);
}
