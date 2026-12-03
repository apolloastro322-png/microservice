import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getProductDetail } from "../api/aggregate";
import { addToCart } from "../api/cartApi";
import { deleteProduct } from "../api/productApi";
import { useAuth } from "../auth/AuthContext";
import AsyncView from "../components/AsyncView";
import ProductImage from "../components/ProductImage";
import QuantityStepper from "../components/QuantityStepper";
import ReviewForm from "../components/ReviewForm";
import ReviewItem from "../components/ReviewItem";
import StarRating from "../components/StarRating";
import { ProductDetailSkeleton } from "../components/Skeletons";
import { useAsync } from "../hooks/useAsync";
import { describeError, formatRupiah } from "../utils/format";

export default function ProductDetailPage() {
  const { id } = useParams(); // nilai :id dari alamat /products/:id
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, data, error, reload } = useAsync(
    () => getProductDetail(id),
    [id],
  );

  const [quantity, setQuantity] = useState(1);
  const [cartMessage, setCartMessage] = useState(null);
  const [adding, setAdding] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  async function handleAddToCart() {
    // Belum login: arahkan ke halaman login, lalu kembali ke produk ini.
    if (!user) {
      navigate("/login", { state: { from: location.pathname } });
      return;
    }

    setAdding(true);
    setCartMessage(null);
    try {
      await addToCart(user.id, Number(id), Math.max(1, quantity));
      setCartMessage({ type: "success", text: "Produk masuk ke keranjang." });
    } catch (err) {
      setCartMessage({ type: "error", text: describeError(err) });
    } finally {
      setAdding(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProduct(id);
      navigate("/");
    } catch (err) {
      setDeleteError(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Link
          to="/"
          className="rounded transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Produk
        </Link>
        <span aria-hidden="true">/</span>
        <span className="min-w-0 truncate font-medium text-foreground">
          {data?.product.name ?? "Detail produk"}
        </span>
      </nav>

      <AsyncView
        loading={loading}
        error={error}
        onRetry={reload}
        skeleton={<ProductDetailSkeleton />}
      >
        {data && (
          <>
            <div className="mt-6 grid gap-8 lg:grid-cols-2 lg:gap-12">
              <ProductImage
                product={data.product}
                className="mx-auto aspect-square w-full max-w-md rounded-3xl border border-border lg:max-w-none"
              />

              <div className="flex flex-col">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  {data.product.name}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {data.reviews && (
                    <StarRating
                      average={data.reviews.summary.average_rating}
                      total={data.reviews.summary.total_reviews}
                    />
                  )}
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className={`inline-block h-1.5 w-1.5 rounded-full ${
                        data.product.stock > 0 ? "bg-primary" : "bg-red-400"
                      }`}
                    />
                    {data.product.stock > 0
                      ? `Stok tersedia (${data.product.stock})`
                      : "Stok habis"}
                  </p>
                </div>

                <p className="mt-5 text-3xl font-semibold tabular-nums text-primary">
                  {formatRupiah(data.product.price)}
                </p>
                <p className="mt-5 max-w-prose leading-relaxed text-muted-foreground">
                  {data.product.description}
                </p>

                <Card className="mt-8">
                  <CardContent>
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Jumlah
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <QuantityStepper
                        value={quantity}
                        onChange={setQuantity}
                        disabled={adding}
                      />
                      <Button
                        type="button"
                        onClick={handleAddToCart}
                        disabled={adding}
                        className="flex-1 py-2.5 sm:flex-none sm:px-8"
                      >
                        {adding ? "Menambahkan..." : "Masukkan ke keranjang"}
                      </Button>
                    </div>
                    {cartMessage && (
                      <Alert
                        role={
                          cartMessage.type === "success" ? "status" : "alert"
                        }
                        variant={
                          cartMessage.type === "success"
                            ? "default"
                            : "destructive"
                        }
                        className={
                          cartMessage.type === "success"
                            ? "mt-3 border-primary/30 bg-primary/10"
                            : "mt-3"
                        }
                      >
                        <AlertDescription
                          className={
                            cartMessage.type === "success"
                              ? "text-primary"
                              : undefined
                          }
                        >
                          {cartMessage.text}
                        </AlertDescription>
                      </Alert>
                    )}

                    {user?.role === "admin" && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <p className="text-xs text-muted-foreground">
                          Hanya admin yang melihat tindakan ini.
                        </p>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteOpen(true);
                          }}
                        >
                          Hapus produk
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>

            <div className="mt-14 grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
              <div>
                <h2 className="text-lg font-semibold text-foreground">
                  Ulasan pembeli
                </h2>
                {data.reviews ? (
                  <ul className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card px-5">
                    {data.reviews.reviews.map((review) => (
                      <ReviewItem
                        key={review.id}
                        review={review}
                        userId={user?.id}
                        onChanged={reload}
                      />
                    ))}
                    {data.reviews.reviews.length === 0 && (
                      <li className="py-6 text-center text-sm text-muted-foreground">
                        Belum ada review. Jadilah yang pertama.
                      </li>
                    )}
                  </ul>
                ) : (
                  <Alert variant="destructive" className="mt-4">
                    <AlertDescription>
                      Review tidak dapat dimuat saat ini.
                    </AlertDescription>
                  </Alert>
                )}
              </div>

              <ReviewForm productId={Number(id)} onCreated={reload} />
            </div>
          </>
        )}
      </AsyncView>

      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => !deleting && setDeleteOpen(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus produk ini?</AlertDialogTitle>
            <AlertDialogDescription>
              {data?.product.name ?? "Produk"} akan dihapus permanen. Tindakan
              ini tidak bisa dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deleteError && (
            <Alert variant="destructive">
              <AlertDescription>{describeError(deleteError)}</AlertDescription>
            </Alert>
          )}

          <AlertDialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Menghapus..." : "Hapus"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
