import { LogOutIcon, ShoppingCart } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { getCart } from "../api/cartApi";
import { useAuth } from "../auth/AuthContext";
import { UserIcon } from "./Icons";

const linkClass = ({ isActive }) =>
  cn(
    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:hidden",
    isActive
      ? "bg-primary text-primary-foreground"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

const cartLinkClass = ({ isActive }) =>
  cn(
    "flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
    isActive
      ? "text-primary"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

export default function Navbar() {
  const { user, logout } = useAuth();
  const userId = user?.id;
  const [cartCount, setCartCount] = useState(0);

  useEffect(() => {
    if (!userId) return;

    let active = true;
    function loadCount() {
      getCart(userId)
        .then((cart) => {
          if (active) {
            setCartCount(
              (cart.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
            );
          }
        })
        .catch(() => {}); // cart-service bermasalah: badge tetap seperti sebelumnya.
    }
    loadCount();
    window.addEventListener("cart:changed", loadCount);
    return () => {
      active = false;
      window.removeEventListener("cart:changed", loadCount);
    };
  }, [userId]);

  const badgeCount = user ? cartCount : 0;

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3">
        <div className="flex items-center gap-3 sm:gap-6">
          <NavLink
            to="/"
            className="flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="text-base font-semibold tracking-tight text-primary">
              Toko Online
            </span>
          </NavLink>

          <NavLink to="/" end className={linkClass}>
            Produk
          </NavLink>
          <NavLink to="/orders" className={linkClass}>
            Pesanan
          </NavLink>
        </div>
        <nav className="flex items-center gap-1">
          <NavLink to="/cart" className={cartLinkClass}>
            <span className="relative">
              <ShoppingCart className="h-5 w-5" />
              {badgeCount > 0 && (
                <span className="absolute -top-2 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none tabular-nums text-primary-foreground ring-2 ring-background">
                  {badgeCount}
                  <span className="sr-only"> item</span>
                </span>
              )}
            </span>
            Keranjang
          </NavLink>

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-1.5 px-2">
                  <UserIcon className="h-4 w-4" />
                  <span className="max-w-32 truncate">{user.name}</span>
                  {user.role === "admin" && (
                    <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                      admin
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <span className="block truncate text-sm font-medium text-foreground">
                    {user.name}
                  </span>
                  <span className="block font-normal">
                    {user.role === "admin" ? "Admin toko" : "Customer"}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={logout}>
                  <LogOutIcon />
                  Keluar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button asChild variant="outline" size="sm">
              <NavLink to="/login">Masuk</NavLink>
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}
