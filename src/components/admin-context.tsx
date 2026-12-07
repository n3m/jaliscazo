"use client";

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";

interface AdminContextValue {
  isAdmin: boolean;
  login: (password: string) => Promise<boolean>;
  logout: () => void;
  /** Call when an admin request returns 401: the session ended on the server. */
  sessionExpired: () => void;
}

const AdminContext = createContext<AdminContextValue>({
  isAdmin: false,
  login: async () => false,
  logout: () => {},
  sessionExpired: () => {},
});

export function useAdmin() {
  return useContext(AdminContext);
}

// The session lives in an httpOnly cookie set by the server. The password is
// never kept in the browser.
export function AdminProvider({ children }: { children: ReactNode }) {
  const [isAdmin, setIsAdmin] = useState(false);

  // Restore the session state on mount
  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/auth")
      .then((res) => (res.ok ? res.json() : { isAdmin: false }))
      .then((data) => {
        if (!cancelled) setIsAdmin(data.isAdmin === true);
      })
      .catch(() => {});
    // Remove the password stored by earlier versions
    sessionStorage.removeItem("jaliscazo_admin_pw");
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (pw: string): Promise<boolean> => {
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw }),
      });
      setIsAdmin(res.ok);
      return res.ok;
    } catch {
      return false;
    }
  }, []);

  const logout = useCallback(() => {
    setIsAdmin(false);
    fetch("/api/admin/auth", { method: "DELETE" }).catch(() => {});
  }, []);

  const sessionExpired = useCallback(() => setIsAdmin(false), []);

  return (
    <AdminContext.Provider value={{ isAdmin, login, logout, sessionExpired }}>
      {children}
    </AdminContext.Provider>
  );
}
