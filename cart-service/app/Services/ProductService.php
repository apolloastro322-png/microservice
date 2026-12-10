<?php

namespace App\Services;

use Exception;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

class ProductService
{
    /**
     * Status yang layak diulang (Bab 8: sama dengan gateway/Flask).
     * 404, 422, dan 500 sengaja tidak termasuk — mengulang 404/422
     * hanya membuang waktu, dan 500 tidak diulang per konvensi bab ini.
     */
    private const RETRYABLE_STATUSES = [408, 429, 502, 503, 504];

    public function getProduct(int $productId): ?array
    {
        try {
            // Timeout 1 detik per percobaan dan paling banyak 2 percobaan
            // (retry(2) = jumlah percobaan maksimum, bukan pengulangan),
            // sehingga kasus terburuk ~2 detik + jeda tetap di bawah
            // proxyTimeout gateway 3000ms. Nilai literal mengikuti Bab 8;
            // bab itu tidak menambahkan timeout/retries ke config/services.php.
            // throw: false membuat Laravel mengembalikan response terakhir
            // setelah percobaan habis, bukan melempar RequestException.
            // ConnectionException (gagal konek/timeout) tetap dilempar
            // sekalipun throw: false, dan ditangkap di bawah.
            $response = Http::baseUrl(config('services.product.url'))
                ->timeout(1)
                ->retry(
                    2,
                    fn (int $attempt, Exception $exception) => $attempt * 100,
                    fn (Throwable $exception) => $this->shouldRetry($exception),
                    throw: false,
                )
                ->get("/products/{$productId}");

            if ($response->successful() && isset($response->json()['data'])) {
                return $response->json()['data'];
            }

            // 404 adalah hasil domain yang sah (produk tidak ditemukan),
            // bukan kegagalan service — pemanggil yang menanganinya.
            // Status gagal lain setelah percobaan habis dicatat seperti
            // kegagalan exception di bawah.
            if ($response->status() !== 404) {
                Log::error('Gagal mengambil data product', [
                    'product_id' => $productId,
                    'error' => "product-service menjawab {$response->status()}",
                ]);
            }

            return null;
        } catch (Throwable $e) {
            Log::error('Gagal mengambil data product', [
                'product_id' => $productId,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    private function shouldRetry(Throwable $exception): bool
    {
        if ($exception instanceof ConnectionException) {
            return true;
        }

        return $exception instanceof RequestException
            && in_array($exception->response->status(), self::RETRYABLE_STATUSES, true);
    }
}
