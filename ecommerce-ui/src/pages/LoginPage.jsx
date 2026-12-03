// src/pages/LoginPage.jsx
// Halaman login: username dan password, lalu kembali ke halaman yang tadi dituju.
import { useState } from "react";
import { LockKeyholeIcon, LogInIcon } from "lucide-react";
import { Navigate, Link, useLocation, useNavigate } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "../auth/AuthContext";
import Loading from "../components/Loading";
import { UserIcon } from "../components/Icons";
import { describeError } from "../utils/format";

export default function LoginPage() {
  const { user, ready, notice, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from ?? "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Masih memeriksa token yang tersimpan: jangan tampilkan formulir dulu.
  if (!ready) {
    return (
      <div className="py-16" aria-busy="true">
        <span className="sr-only">Memeriksa sesi...</span>
        <Loading />
      </div>
    );
  }

  // Sudah login: tidak perlu melihat halaman ini.
  if (user) return <Navigate to={from} replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(username, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto grid max-w-5xl gap-8 py-4 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:py-10">
      <div className="swatch-cut relative hidden overflow-hidden rounded-3xl bg-primary px-8 py-10 text-primary-foreground lg:block">
        <div
          aria-hidden="true"
          className="bg-grid-ink pointer-events-none absolute inset-0 opacity-40"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full border-[2.5rem] border-black/5"
        />
        <div className="relative">
          <h2 className="mt-6 max-w-sm text-4xl font-bold leading-tight tracking-tight">
            Masuk, lalu lanjutkan belanja.
          </h2>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-primary-foreground/70">
            Keranjang, pesanan, dan review terhubung ke akunmu. Sesi berakhir
            otomatis dalam 15 menit.
          </p>
          <div className="mt-8 space-y-2 text-sm text-primary-foreground/80">
            <p>Akun demo:</p>
            <p className="font-semibold">
              budi · siti · admin — password rahasia123
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            Masuk
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Gunakan username dan password akun toko kamu.
          </p>
        </CardHeader>
        <CardContent>
          {notice && (
            <Alert className="mb-4 border-primary/30 bg-primary/10">
              <AlertDescription className="text-primary">
                {notice}
              </AlertDescription>
            </Alert>
          )}

          <form className="grid gap-4" onSubmit={handleSubmit}>
            <div className="grid gap-1.5">
              <Label htmlFor="login-username">Username</Label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-username"
                  className="pl-8"
                  value={username}
                  autoComplete="username"
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="login-password">Password</Label>
              <div className="relative">
                <LockKeyholeIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-password"
                  type="password"
                  className="pl-8"
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{describeError(error)}</AlertDescription>
              </Alert>
            )}

            <Button type="submit" disabled={submitting} className="mt-1 w-full">
              <LogInIcon />
              {submitting ? "Memeriksa..." : "Masuk"}
            </Button>
          </form>

          <p className="mt-4 text-sm text-muted-foreground">
            Belum punya akun?{" "}
            <Link
              to="/"
              className="rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              Kembali belanja
            </Link>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
