<?php

namespace App\Exceptions;

use RuntimeException;

// Dilempar oleh ProductClient kalau product-service tidak menjawab atau
// menjawab dengan status gagal. Controller menangkapnya dan mengubahnya
// menjadi response 503.
class ProductServiceUnavailable extends RuntimeException {}
