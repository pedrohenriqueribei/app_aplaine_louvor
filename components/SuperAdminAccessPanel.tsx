"use client";

import React, { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { auth } from "@/lib/firebase";
import { ShieldAlert, AlertTriangle, CheckCircle2, Loader2, Mail } from "lucide-react";

export function SuperAdminAccessPanel() {
  const { isSuperAdmin } = useAuth();
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ message: string; count: number } | null>(null);

  if (!isSuperAdmin) return null;

  const handleSyncClaims = async () => {
    setSyncing(true);
    setSyncResult(null);
    setError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Não autenticado");

      const response = await fetch("/api/admin/sync-claims", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erro ao sincronizar claims.");
      }

      setSyncResult({ message: data.message, count: data.totalFixes || 0 });
    } catch (err: any) {
      setError(err.message || "Erro inesperado ao sincronizar claims.");
    } finally {
      setSyncing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    setIsSubmitting(true);
    setSuccess(null);
    setError(null);

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Não autenticado");

      const response = await fetch("/api/set-super-admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Erro ao conceder permissões.");
      }

      setSuccess(data.message || "Permissão concedida com sucesso.");
      setEmail("");
    } catch (err: any) {
      setError(err.message || "Erro inesperado.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 md:p-8">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-3 mb-4">
          <ShieldAlert className="w-5 h-5 text-blue-500" />
          Conceder Acesso Super Admin
        </h2>

        <p className="text-slate-500 dark:text-slate-400 mb-6 text-sm">
          Informe o e-mail de um usuário já cadastrado para conceder privilégios
          de Super Administrador. Esta ação garante acesso global a todas as
          igrejas e usuários da plataforma.
        </p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
              E-mail do Usuário
            </label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="usuario@dominio.com"
                className="w-full pl-12 pr-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-slate-800 dark:text-white transition-all"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-3 p-4 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl border border-red-200 dark:border-red-800">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <p className="font-medium text-sm">{error}</p>
            </div>
          )}

          {success && (
            <div className="flex items-center gap-3 p-4 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-xl border border-green-200 dark:border-green-800">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <p className="font-medium text-sm">{success}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={!email.trim() || isSubmitting}
            className="w-full sm:w-auto px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:hover:bg-blue-600 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              "Conceder Acesso"
            )}
          </button>
        </form>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 md:p-8">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-3 mb-4">
          Auditoria de Privilégios Globais
        </h2>

        <p className="text-slate-500 dark:text-slate-400 mb-6 text-sm">
          Verifique todos os usuários da plataforma e sincronize os Custom Claims
          do Firebase Auth com os perfis salvos no Firestore.
        </p>

        {syncResult && (
          <div className="flex items-center gap-3 p-4 mb-6 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-xl border border-green-200 dark:border-green-800">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <p className="font-medium text-sm">
              {syncResult.message} ({syncResult.count} correções aplicadas)
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={handleSyncClaims}
          disabled={syncing}
          className="w-full sm:w-auto px-8 py-3 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2"
        >
          {syncing ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" /> Sincronizando...
            </>
          ) : (
            "Verificar e Corrigir Custom Claims"
          )}
        </button>
      </div>
    </div>
  );
}
