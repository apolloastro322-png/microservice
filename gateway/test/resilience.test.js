// test/resilience.test.js
// Uji terpisah untuk backoffDelay, retry, dan createBreaker: tanpa jaringan,
// waktu dan keacakan diganti fungsi palsu.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { backoffDelay, retry, createBreaker } from "../resilience.js";
import { CircuitOpenError } from "../failures.js";

// ---- util ---------------------------------------------------------------

function failingTask(failuresBeforeSuccess, makeError = () => new Error("gagal")) {
  let calls = 0;
  const task = async () => {
    calls++;
    if (calls <= failuresBeforeSuccess) throw makeError(calls);
    return "hasil";
  };
  return { task, calls: () => calls };
}

function retryOptions(overrides = {}) {
  const state = { clock: 0, waits: [] };
  const options = {
    retries: 2,
    baseMs: 100,
    capMs: 1000,
    budgetMs: 10000,
    random: () => 0.5,
    now: () => state.clock,
    wait: async (ms) => {
      state.waits.push(ms);
      state.clock += ms;
    },
    ...overrides,
  };
  return { options, state };
}

// ---- backoffDelay -------------------------------------------------------

describe("backoffDelay", () => {
  it("memberi jeda nol saat random() = 0 (lantai nol)", () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      assert.equal(backoffDelay(attempt, { baseMs: 100, capMs: 1000 }, () => 0), 0);
    }
  });

  it("naik dua kali lipat setiap percobaan (eksponensial)", () => {
    const opts = { baseMs: 100, capMs: 10000 };
    // random() = 0.5 -> separuh dari ceiling: 100, 200, 400, 800, ...
    assert.equal(backoffDelay(0, opts, () => 0.5), 50);
    assert.equal(backoffDelay(1, opts, () => 0.5), 100);
    assert.equal(backoffDelay(2, opts, () => 0.5), 200);
    assert.equal(backoffDelay(3, opts, () => 0.5), 400);
  });

  it("tidak pernah melewati capMs", () => {
    const opts = { baseMs: 100, capMs: 150 };
    for (let attempt = 0; attempt < 10; attempt++) {
      const delay = backoffDelay(attempt, opts, () => 0.999);
      assert.ok(delay <= 150, `attempt ${attempt}: ${delay} > 150`);
      assert.ok(delay < 150);
    }
    // Pada ceiling yang sudah mentok cap, hasilnya tetap di bawah cap.
    assert.equal(backoffDelay(10, opts, () => 0.999), 149);
  });

  it("hasilnya bilangan bulat (Math.floor)", () => {
    const delay = backoffDelay(0, { baseMs: 100, capMs: 1000 }, () => 0.333);
    assert.equal(delay, 33);
    assert.ok(Number.isInteger(delay));
  });
});

// ---- retry --------------------------------------------------------------

describe("retry", () => {
  it("langsung berhasil pada percobaan pertama tanpa menunggu", async () => {
    const { task, calls } = failingTask(0);
    const { options, state } = retryOptions();
    assert.equal(await retry(task, options), "hasil");
    assert.equal(calls(), 1);
    assert.deepEqual(state.waits, []);
  });

  it("mengulang setelah gagal lalu berhasil, dengan jeda backoff", async () => {
    const { task, calls } = failingTask(2);
    const { options, state } = retryOptions({ retries: 2 });
    assert.equal(await retry(task, options), "hasil");
    assert.equal(calls(), 3);
    // attempt 0: ceiling 100 * 0.5; attempt 1: ceiling 200 * 0.5
    assert.deepEqual(state.waits, [50, 100]);
  });

  it("berhenti pada error yang tidak boleh diulang (shouldRetry = false)", async () => {
    const boom = new Error("tidak boleh diulang");
    boom.code = "NON_RETRYABLE";
    const { task, calls } = failingTask(10, () => boom);
    const { options, state } = retryOptions({
      retries: 5,
      shouldRetry: (error) => error.code !== "NON_RETRYABLE",
    });
    await assert.rejects(retry(task, options), (error) => error === boom);
    assert.equal(calls(), 1);
    assert.deepEqual(state.waits, []);
  });

  it("menghormati Retry-After: jeda dipilih yang lebih lama dari permintaan service", async () => {
    const rateLimited = new Error("terlalu banyak");
    rateLimited.retryAfterMs = 500;
    const { task, calls } = failingTask(1, () => rateLimited);
    const { options, state } = retryOptions({ retries: 1 });
    assert.equal(await retry(task, options), "hasil");
    assert.equal(calls(), 2);
    // backoff biasa hanya 50 ms, tapi service meminta 500 ms.
    assert.deepEqual(state.waits, [500]);
  });

  it("berhenti lebih awal kalau sisa anggaran tidak cukup untuk menunggu", async () => {
    let clock = 0;
    const waits = [];
    const { task, calls } = failingTask(10);
    await assert.rejects(
      retry(task, {
        retries: 10,
        baseMs: 100,
        capMs: 1000,
        budgetMs: 40,
        random: () => 0.5,
        now: () => clock,
        wait: async (ms) => {
          waits.push(ms);
          clock += ms;
        },
      }),
    );
    assert.equal(calls(), 1); // jeda 50 ms sudah melebihi sisa anggaran 40 ms
    assert.deepEqual(waits, []);
  });

  it("menyerah setelah retries habis dan melempar error terakhir", async () => {
    const errors = [new Error("ke-1"), new Error("ke-2"), new Error("ke-3")];
    let calls = 0;
    const task = async () => {
      throw errors[calls++];
    };
    const { options, state } = retryOptions({ retries: 2 });
    await assert.rejects(retry(task, options), (error) => error === errors[2]);
    assert.equal(calls, 3); // 1 percobaan pertama + 2 pengulangan
    assert.deepEqual(state.waits, [50, 100]);
  });

  it("remainingMs yang diterima task mengecil mengikuti anggaran", async () => {
    const seen = [];
    let calls = 0;
    const task = async ({ attempt, remainingMs }) => {
      seen.push({ attempt, remainingMs });
      calls++;
      if (calls < 3) throw new Error("gagal");
      return "hasil";
    };
    const { options } = retryOptions({ retries: 2, budgetMs: 1000 });
    assert.equal(await retry(task, options), "hasil");
    assert.deepEqual(seen, [
      { attempt: 0, remainingMs: 1000 },
      { attempt: 1, remainingMs: 950 },
      { attempt: 2, remainingMs: 850 },
    ]);
    for (let i = 1; i < seen.length; i++) {
      assert.ok(seen[i].remainingMs < seen[i - 1].remainingMs);
    }
  });

  it("retryAfterMs yang melebihi sisa anggaran juga menghentikan retry", async () => {
    const tooLong = new Error("tunggu lama");
    tooLong.retryAfterMs = 5000;
    const { task, calls } = failingTask(10, () => tooLong);
    const { options, state } = retryOptions({ retries: 3, budgetMs: 1000 });
    await assert.rejects(retry(task, options), (error) => error === tooLong);
    assert.equal(calls(), 1);
    assert.deepEqual(state.waits, []);
  });
});

// ---- createBreaker ------------------------------------------------------

function makeBreaker(overrides = {}) {
  const state = { clock: 0 };
  const breaker = createBreaker({
    name: "product-service",
    failureThreshold: 3,
    resetMs: 1000,
    now: () => state.clock,
    ...overrides,
  });
  return { breaker, state };
}

const alwaysFail = (message = "service mati") => async () => {
  throw new Error(message);
};

async function openBreaker(breaker) {
  for (let i = 0; i < 3; i++) {
    await assert.rejects(breaker.execute(alwaysFail()));
  }
}

describe("createBreaker", () => {
  it("snapshot awal: closed, failures 0, retryAfterMs 0", () => {
    const { breaker } = makeBreaker();
    assert.deepEqual(breaker.snapshot(), {
      name: "product-service",
      state: "closed",
      failures: 0,
      retryAfterMs: 0,
    });
  });

  it("terbuka setelah kegagalan berturut-turut mencapai ambang", async () => {
    const { breaker } = makeBreaker();
    await assert.rejects(breaker.execute(alwaysFail()));
    assert.equal(breaker.snapshot().state, "closed");
    assert.equal(breaker.snapshot().failures, 1);

    await assert.rejects(breaker.execute(alwaysFail()));
    assert.equal(breaker.snapshot().state, "closed");
    assert.equal(breaker.snapshot().failures, 2);

    await assert.rejects(breaker.execute(alwaysFail()));
    assert.equal(breaker.snapshot().state, "open");
    assert.equal(breaker.snapshot().failures, 3);
  });

  it("saat terbuka, execute menolak dengan CircuitOpenError tanpa memanggil task", async () => {
    const { breaker } = makeBreaker();
    await openBreaker(breaker);

    let calls = 0;
    await assert.rejects(
      breaker.execute(async () => {
        calls++;
        return "tidak boleh jalan";
      }),
      (error) => {
        assert.ok(error instanceof CircuitOpenError);
        assert.equal(error.name, "CircuitOpenError");
        assert.equal(error.service, "product-service");
        assert.ok(error.retryAfterMs > 0);
        return true;
      },
    );
    assert.equal(calls, 0);
  });

  it("error yang bukan kegagalan service (404) tidak dihitung", async () => {
    const { breaker } = makeBreaker({
      isFailure: (error) => error.status !== 404,
    });
    let calls = 0;
    const notFound = async () => {
      calls++;
      const error = new Error("tidak ditemukan");
      error.status = 404;
      throw error;
    };
    for (let i = 0; i < 5; i++) {
      await assert.rejects(breaker.execute(notFound), (error) => error.status === 404);
    }
    assert.equal(calls, 5); // breaker tidak pernah menolak
    assert.equal(breaker.snapshot().state, "closed");
    assert.equal(breaker.snapshot().failures, 0);
  });

  it("keberhasilan mereset hitungan kegagalan berturut-turut", async () => {
    const { breaker } = makeBreaker();
    await assert.rejects(breaker.execute(alwaysFail()));
    await assert.rejects(breaker.execute(alwaysFail()));
    assert.equal(breaker.snapshot().failures, 2);

    assert.equal(await breaker.execute(async () => "hidup"), "hidup");
    assert.equal(breaker.snapshot().failures, 0);
    assert.equal(breaker.snapshot().state, "closed");

    await assert.rejects(breaker.execute(alwaysFail()));
    await assert.rejects(breaker.execute(alwaysFail()));
    assert.equal(breaker.snapshot().state, "closed");
    assert.equal(breaker.snapshot().failures, 2);
  });

  it("setelah resetMs, satu probe boleh lewat; probe sukses menutup breaker", async () => {
    const { breaker, state } = makeBreaker();
    await openBreaker(breaker);

    state.clock += 999; // belum cukup lama
    await assert.rejects(breaker.execute(async () => "x"), CircuitOpenError);

    state.clock += 1; // tepat resetMs
    assert.equal(await breaker.execute(async () => "pulih"), "pulih");
    assert.equal(breaker.snapshot().state, "closed");
    assert.equal(breaker.snapshot().failures, 0);
    assert.equal(breaker.snapshot().retryAfterMs, 0);
  });

  it("probe gagal membuka breaker lagi", async () => {
    const { breaker, state } = makeBreaker();
    await openBreaker(breaker);

    state.clock += 1000;
    await assert.rejects(breaker.execute(alwaysFail("masih mati")));
    assert.equal(breaker.snapshot().state, "open");

    let calls = 0;
    await assert.rejects(
      breaker.execute(async () => {
        calls++;
      }),
      CircuitOpenError,
    );
    assert.equal(calls, 0);
  });

  it("probe kedua ditolak saat probe pertama masih berjalan", async () => {
    const { breaker, state } = makeBreaker();
    await openBreaker(breaker);
    state.clock += 1000;

    let releaseProbe;
    const gate = new Promise((resolve) => {
      releaseProbe = resolve;
    });
    const probe = breaker.execute(async () => {
      await gate;
      return "probe berhasil";
    });

    // Probe pertama masih menggantung: yang kedua harus ditolak.
    let secondCalls = 0;
    await assert.rejects(
      breaker.execute(async () => {
        secondCalls++;
      }),
      CircuitOpenError,
    );
    assert.equal(secondCalls, 0);

    releaseProbe();
    assert.equal(await probe, "probe berhasil");
    assert.equal(breaker.snapshot().state, "closed");
  });

  it("snapshot saat terbuka memberi sisa retryAfterMs yang mengecil", async () => {
    const { breaker, state } = makeBreaker();
    await openBreaker(breaker);
    assert.equal(breaker.snapshot().retryAfterMs, 1000);
    state.clock += 400;
    assert.equal(breaker.snapshot().retryAfterMs, 600);
    assert.equal(breaker.snapshot().state, "open");
    assert.equal(breaker.snapshot().name, "product-service");
  });

  it("tryAcquire/release mengatur jatah probe di half-open", async () => {
    const { breaker, state } = makeBreaker();
    await openBreaker(breaker);
    assert.equal(breaker.tryAcquire(), false);

    state.clock += 1000;
    assert.equal(breaker.tryAcquire(), true); // probe pertama
    assert.equal(breaker.tryAcquire(), false); // probe lain ditolak
    breaker.release();
    assert.equal(breaker.tryAcquire(), true); // jatah dikembalikan
    breaker.recordSuccess();
    assert.equal(breaker.snapshot().state, "closed");
  });

  it("execute mengembalikan nilai task saat berhasil", async () => {
    const { breaker } = makeBreaker();
    assert.equal(await breaker.execute(async () => 42), 42);
    assert.equal(breaker.snapshot().failures, 0);
  });
});
