// src/components/RequireAuth.jsx
// Penjaga halaman: yang belum login diarahkan ke halaman login.
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Loading from "./Loading";

export default function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();

  if (!ready) {
    return (
      <div className="py-16" aria-busy="true">
        <span className="sr-only">Memeriksa sesi...</span>
        <Loading />
      </div>
    );
  }

  // state.from menyimpan halaman yang tadi dituju, supaya setelah login kita kembali ke sana.
  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }

  return children;
}
