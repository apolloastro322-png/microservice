# app/clients/product_client.py
# Klien HTTP untuk berbicara dengan product-service. Satu-satunya tempat yang tahu alamat
# dan cara memanggil service itu, lapisan lain cukup memakai fungsi product_exists().

import os

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from app.exceptions import ProductServiceUnavailableError

# Batas waktu per percobaan, dalam detik. Panggilan ini terjadi di belakang
# gateway, jadi waktu terburuknya (2 percobaan x 1 detik + jeda retry) harus
# tetap di bawah batas diam proxy gateway, yaitu 3000 ms (3 detik). Tanpa
# batas ini, product-service yang macet akan membuat request ke
# review-service ikut menggantung, dan gateway menyerah lebih dulu.
TIMEOUT_SECONDS = 1

# Satu sesi dipakai bersama supaya koneksi bisa dipakai ulang.
# total=1 berarti satu pengulangan, jadi paling banyak dua percobaan.
# Hanya GET yang diulang, dan hanya untuk status yang sifatnya sementara.
retry = Retry(
    total=1,
    backoff_factor=0.1,
    backoff_jitter=0.1,
    status_forcelist=[408, 429, 502, 503, 504],
    allowed_methods=["GET"],
    respect_retry_after_header=True,
    raise_on_status=False,
)
session = requests.Session()
session.mount("http://", HTTPAdapter(max_retries=retry))
session.mount("https://", HTTPAdapter(max_retries=retry))


def _timeout_seconds():
    # Dibaca saat fungsi dipanggil (bukan saat import) supaya nilai dari .env
    # sudah terbaca oleh load_dotenv(), sama seperti PRODUCT_SERVICE_URL.
    try:
        return float(os.getenv("PRODUCT_TIMEOUT_SECONDS", TIMEOUT_SECONDS))
    except (TypeError, ValueError):
        return TIMEOUT_SECONDS


# True kalau produk ada, False kalau product-service membalas 404.
# Kalau service tidak bisa dijangkau atau membalas error lain, lempar ProductServiceUnavailableError.
def product_exists(product_id):
    # Alamat dibaca saat fungsi dipanggil, bukan saat file di-import,
    # supaya nilai dari .env sudah terbaca oleh load_dotenv().
    base_url = os.getenv("PRODUCT_SERVICE_URL", "http://localhost:3000")

    try:
        response = session.get(f"{base_url}/products/{product_id}", timeout=_timeout_seconds())
    except requests.RequestException as error:
        # Mencakup koneksi ditolak, DNS gagal, dan timeout.
        raise ProductServiceUnavailableError("Product service tidak dapat dihubungi") from error

    if response.status_code == 404:
        return False
    if not response.ok:
        raise ProductServiceUnavailableError(f"Product service membalas error {response.status_code}")
    return True
