"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import styles from "./ahli-gizi.module.css";
import { apiGetMe, apiListConsultations, apiListFoodRequests, apiLogout } from "@/lib/api";
import { classifyConsultation } from "@/components/coach/types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";

const NAV_ITEMS = [
  { href: "/ahli-gizi", icon: "dashboard", label: "Ringkasan" },
  { href: "/ahli-gizi/pasien", icon: "medical_services", label: "Konsultasi Pasien" },
  { href: "/ahli-gizi/katalog", icon: "restaurant_menu", label: "Validasi Makanan" },
];

function confirmLeaveIfDirty(e?: React.MouseEvent): boolean {
  if (
    typeof document !== "undefined" &&
    document.documentElement.dataset.unsavedAgNotes === "1" &&
    !window.confirm("Catatan ahli gizi belum disimpan. Tetap keluar dari halaman ini?")
  ) {
    e?.preventDefault();
    return false;
  }
  return true;
}

export default function AhliGiziLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<{ full_name?: string; specialization?: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [badges, setBadges] = useState({ waitingConsultations: 0, pendingFoods: 0 });

  const loadBadges = useCallback(async () => {
    try {
      const [consulRes, foodRes] = await Promise.all([
        apiListConsultations().catch(() => ({ ok: false, data: null })),
        apiListFoodRequests(true).catch(() => ({ ok: false, data: null })),
      ]);
      const waitingConsultations =
        consulRes.ok && Array.isArray(consulRes.data)
          ? consulRes.data.filter((c) => classifyConsultation(c) === "waiting").length
          : null;
      const pendingFoods =
        foodRes.ok && foodRes.data?.counts
          ? Number(foodRes.data.counts.pending) || 0
          : null;
      setBadges((prev) => ({
        waitingConsultations: waitingConsultations ?? prev.waitingConsultations,
        pendingFoods: pendingFoods ?? prev.pendingFoods,
      }));
    } catch {}
  }, []);

  const checkSession = useCallback(() => {
    setAuthError(false);
    apiGetMe()
      .then(({ ok, status, data }) => {
        if (!ok) {
          if (status === 401) {
            router.replace("/login?role=ahli_gizi");
          } else {
            setAuthError(true);
          }
          return;
        }
        if (data?.role !== "nutritionist" && data?.role !== "ahli_gizi") {
          router.replace("/login?role=ahli_gizi");
          return;
        }
        setUser(data);
        setReady(true);
      })
      .catch(() => {
        setAuthError(true);
      });
  }, [router]);

  useEffect(() => {
    if (!document.getElementById("jimamet-material-symbols")) {
      const link = document.createElement("link");
      link.id = "jimamet-material-symbols";
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,400..700,0..1,0&display=swap";
      document.head.appendChild(link);
    }

    const rafId = requestAnimationFrame(() => {
      checkSession();
    });
    return () => cancelAnimationFrame(rafId);
  }, [checkSession]);

  useEffect(() => {
    if (!ready) return;
    const rafId = requestAnimationFrame(() => {
      void loadBadges();
    });
    const onRefresh = () => {
      void loadBadges();
    };
    window.addEventListener("ag-badges-refresh", onRefresh);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("ag-badges-refresh", onRefresh);
    };
  }, [ready, loadBadges]);

  useAutoRefresh(() => {
    void loadBadges();
  }, 15000, ready);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    if (!confirmLeaveIfDirty()) return;
    await apiLogout();
    router.replace("/login?role=ahli_gizi");
  };

  if (authError) {
    return (
      <div className={styles.authGuardState}>
        <p style={{ fontWeight: 600, margin: 0 }}>Gagal terhubung ke server.</p>
        <button type="button" className={styles.btnSecondary} onClick={checkSession}>
          Coba Lagi
        </button>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className={styles.authGuardState}>
        <p style={{ color: "#525b50", margin: 0 }}>Memuat Portal Ahli Gizi...</p>
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      {mobileMenuOpen && (
        <div
          className={styles.sidebarOverlay}
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`${styles.sidebar} ${mobileMenuOpen ? styles.sidebarOpen : ""}`}>
        <div className={styles.brand}>
          <span className={styles.brandIcon}>
            <Image src="/jimamet_logo.webp" alt="Jimamet Logo" width={48} height={48} style={{ objectFit: "contain" }} />
          </span>
          <div>
            <div className={styles.brandName}>Jimamet Expert</div>
            <div className={styles.brandSub}>Portal Ahli Gizi</div>
          </div>
        </div>

        <nav className={styles.nav} aria-label="Navigasi Portal Ahli Gizi">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/ahli-gizi"
                ? pathname === item.href
                : pathname.startsWith(item.href);
            const badgeCount =
              item.href === "/ahli-gizi/pasien"
                ? badges.waitingConsultations
                : item.href === "/ahli-gizi/katalog"
                  ? badges.pendingFoods
                  : 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  if (!active && !confirmLeaveIfDirty(e)) return;
                  setMobileMenuOpen(false);
                }}
                className={`${styles.navItem} ${active ? styles.navActive : ""}`}
              >
                <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
                {badgeCount > 0 && (
                  <span className={styles.navBadge} aria-label={`${badgeCount} menunggu`}>
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className={styles.sidebarFooter}>
          <div className={styles.agProfile}>
            <div className={styles.agAvatar}>
              {user?.full_name?.[0]?.toUpperCase() ?? "A"}
            </div>
            <div>
              <div className={styles.agName}>{user?.full_name ?? "Ahli Gizi"}</div>
              <div className={styles.agSpec}>{user?.specialization || "Gizi Klinik"}</div>
            </div>
          </div>
          <button type="button" className={styles.logoutBtn} onClick={handleLogout}>
            <span className="material-symbols-outlined" aria-hidden="true">logout</span>
            Keluar
          </button>
        </div>
      </aside>

      <div className={styles.mainWrap}>
        <div className={styles.mobileBar}>
          <button
            type="button"
            className={styles.mobileMenuBtn}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            aria-expanded={mobileMenuOpen}
          >
            <span className="material-symbols-outlined" aria-hidden="true">menu</span>
          </button>
          <span className={styles.brandName}>Jimamet Expert</span>
        </div>
        <main
          className={`${styles.main} ${pathname.startsWith("/ahli-gizi/pasien/") ? styles.mainFlush : ""}`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
