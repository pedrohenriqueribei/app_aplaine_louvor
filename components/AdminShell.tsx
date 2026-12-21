"use client";

import React from "react";
import { useAuth } from "@/components/AuthProvider";
import { useRouter, usePathname } from "next/navigation";
import {
  LogOut,
  LayoutDashboard,
  Users,
  ShieldCheck,
  MessageSquare,
  Menu,
  X,
} from "lucide-react";
import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import { auth } from "@/lib/firebase";
import { signOut } from "firebase/auth";
import { FloatingTopBar } from "@/components/FloatingTopBar";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, isSuperAdmin, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const mainRef = React.useRef<HTMLElement | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const getAdminPageTitle = () => {
    if (pathname.includes("/users")) return "Gestão de Usuários";
    if (pathname.includes("/security")) return "Segurança & Auditoria";
    if (pathname.includes("/messages")) return "Fale Conosco • Mensagens";
    return "Painel Administrativo";
  };

  const isAuthorized = Boolean(
    isSuperAdmin || user?.email === "pedrohenriqueribei@gmail.com"
  );

  React.useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push("/admin/login");
      } else if (!isAuthorized) {
        router.push("/dashboard");
      }
    }
  }, [user, isAuthorized, loading, router]);

  React.useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await signOut(auth);
    router.push("/admin/login");
  };

  if (loading || !user || !isAuthorized) return null;

  const navItems = [
    {
      label: "Visão Geral",
      icon: <LayoutDashboard className="w-5 h-5" />,
      href: "/admin/dashboard",
    },
    {
      label: "Fale Conosco",
      icon: <MessageSquare className="w-5 h-5" />,
      href: "/admin/dashboard/messages",
    },
    {
      label: "Usuários",
      icon: <Users className="w-5 h-5" />,
      href: "/admin/dashboard/users",
    },
    {
      label: "Segurança & Auditoria",
      icon: <ShieldCheck className="w-5 h-5" />,
      href: "/admin/dashboard/security",
    },
  ];

  return (
    <div className="flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 min-h-screen transition-colors duration-300">
      <FloatingTopBar
        title={getAdminPageTitle()}
        subtitle="Painel de Controle Applane"
        user={user}
        userData={{ name: "Administrador" }}
        userRoleTitle="Super Admin"
        containerRef={mainRef}
        isAdmin={true}
      />

      {/* Mobile Top Header */}
      <div className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menu administrativo"
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Link href="/admin/dashboard" className="flex items-center gap-2 min-w-0">
            <div className="bg-white p-1 rounded-lg border border-slate-200 dark:border-slate-700 shadow-xs shrink-0">
              <img
                src="/logo_aplane.png"
                alt="Applane Logo"
                className="h-5 w-auto object-contain"
              />
            </div>
            <span className="text-[10px] uppercase tracking-widest bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 font-bold px-2 py-0.5 rounded-md shrink-0">
              Admin
            </span>
          </Link>
        </div>

        <ThemeToggle
          className="p-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-400 transition-all"
          iconClassName="w-4 h-4"
        />
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Menu do Painel Administrativo"
            className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col h-full shadow-2xl z-10"
          >
            <div className="p-5 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/60">
              <Link
                href="/admin/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2"
              >
                <div className="bg-white p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs flex items-center">
                  <img
                    src="/logo_aplane.png"
                    alt="Applane Logo"
                    className="h-6 w-auto object-contain"
                  />
                </div>
                <span className="text-[10px] uppercase tracking-widest bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 font-bold px-2 py-0.5 rounded-md">
                  Admin
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-4 flex-1 overflow-y-auto">
              <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2 ml-2">
                Painel de Controle
              </p>
              <nav className="flex flex-col gap-1">
                {navItems.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all ${
                        active
                          ? "bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      {item.icon}
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Tema
                </span>
                <ThemeToggle variant="segmented" />
              </div>
              <Link
                href="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center px-4 py-2.5 w-full rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all"
              >
                Voltar ao Portal
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-3 px-4 py-3 w-full rounded-xl font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 transition-all cursor-pointer"
              >
                <LogOut className="w-5 h-5" />
                Sair
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Sidebar Admin */}
      <aside className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex-col hidden md:flex h-screen sticky top-0">
        <div className="p-6 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/60 mb-2">
          <Link href="/admin/dashboard" className="flex items-center gap-2">
            <div className="bg-white p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs flex items-center">
              <img
                src="/logo_aplane.png"
                alt="Applane Logo"
                className="h-7 w-auto object-contain"
              />
            </div>
            <span className="text-[10px] uppercase tracking-widest bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 font-bold px-2 py-0.5 rounded-md">
              Admin
            </span>
          </Link>
        </div>

        <div className="px-4 py-2">
          <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2 ml-2">
            Painel de Controle
          </p>
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all ${
                    active
                      ? "bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400"
                      : "text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-700 dark:hover:text-slate-300"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Tema
            </span>
            <ThemeToggle variant="segmented" />
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-4 py-3 w-full rounded-xl font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 transition-all cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
            Sair
          </button>
        </div>
      </aside>

      <main
        ref={mainRef}
        className="flex-1 p-4 sm:p-6 md:p-10 lg:p-12 overflow-y-auto"
      >
        <header className="mb-8 md:mb-10 pb-6 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1 tracking-wide">
                <span>Applane</span>
                <span>/</span>
                <span className="text-blue-600 dark:text-blue-400 font-bold">
                  Super Admin
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-black text-slate-900 dark:text-slate-50 tracking-tight">
                {getAdminPageTitle()}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-normal mt-1">
                Controle global de igrejas, usuários, auditoria e diretrizes do
                sistema.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <Link
                href="/dashboard"
                className="px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl hover:border-blue-500/50 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all shadow-xs"
              >
                Voltar ao Portal
              </Link>
              <ThemeToggle
                className="hidden md:flex p-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:text-blue-800 dark:hover:text-blue-400 transition-all shadow-xs"
                iconClassName="w-4 h-4"
              />
            </div>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
