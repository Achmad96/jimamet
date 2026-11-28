"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { apiGetMe, apiLogout } from "@/lib/api";

export default function AhliGiziLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<{ full_name?: string; specialization?: string; spesialisasi?: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    apiGetMe().then(({ ok, data }) => {
      const role = data?.role;
      if (!ok || (role !== "nutritionist" && role !== "ahli_gizi")) {
        router.replace("/login");
        return;
      }
      setUser(data);
    });
  }, [router]);

  const handleLogout = async () => {
    await apiLogout();
    router.replace("/login");
  };

  const navItems = [
    {
      href: "/ahli-gizi",
      label: "Ringkasan",
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      ),
    },
    {
      href: "/ahli-gizi/pasien",
      label: "Konsultasi Pasien",
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      ),
    },
  ];

  return (
    <div className="flex min-h-screen bg-surface font-body">
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-on-surface/40 min-[901px]:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* ── Sidebar ── */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col bg-inverse-surface px-4 py-6 text-inverse-on-surface transition-transform duration-200 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full min-[901px]:translate-x-0"
        }`}
      >
        <div className="mb-7 flex items-center gap-3 border-b border-white/8 px-2 pb-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/6 p-1">
            <Image src="/jimamet_logo.webp" alt="Jimamet Logo" width={32} height={32} className="object-contain" />
          </span>
          <div className="min-w-0">
            <div className="font-headline text-[15px] font-bold tracking-[-0.02em] text-inverse-on-surface truncate">
              Jimamet Expert
            </div>
            <div className="mt-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#8fa899]">
              Portal Ahli Gizi
            </div>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1">
          {navItems.map((item) => {
            const active = item.href === "/ahli-gizi" ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-md px-3 py-2.5 text-[13px] font-medium whitespace-nowrap transition-all ${
                  active
                    ? "bg-primary-fixed font-semibold text-primary"
                    : "text-[#b8c7be] hover:bg-white/6 hover:text-inverse-on-surface"
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-col gap-3 border-t border-white/8 pt-4">
          <div className="flex items-center gap-2.5 px-1">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary-container font-headline text-sm font-bold text-primary-fixed">
              {user?.full_name?.[0]?.toUpperCase() ?? "A"}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-inverse-on-surface truncate">
                {user?.full_name ?? "Ahli Gizi"}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#8fa899] truncate">
                {user?.specialization || user?.spesialisasi || "Gizi Klinik"}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 rounded-md border border-white/10 bg-white/4 px-3 py-2 text-xs font-medium text-[#b8c7be] transition-all hover:border-[#ffb4ab]/30 hover:bg-[#ba1a1a]/25 hover:text-[#ffb4ab]"
            onClick={handleLogout}
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* ── Main Content ── */}
      <div className="ml-60 flex min-h-screen flex-1 flex-col min-w-0 max-[900px]:ml-0">
        {/* Mobile Header */}
        <header className="hidden max-[900px]:flex items-center justify-between border-b border-surface-high bg-inverse-surface px-4 py-3 text-inverse-on-surface">
          <div className="flex items-center gap-2.5">
            <Image src="/jimamet_logo.webp" alt="Jimamet Logo" width={26} height={26} className="object-contain" />
            <span className="font-headline text-sm font-bold">Jimamet Expert</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Buka menu"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-transparent text-inverse-on-surface cursor-pointer"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        </header>

        <main className="flex-1 px-8 py-6 max-[900px]:px-4 max-[900px]:py-5">{children}</main>
      </div>
    </div>
  );
}
