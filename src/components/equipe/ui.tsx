import { Label } from "@/components/ui/Field";
import { cn } from "@/lib/utils";
import { ROTULO_DIA, type TipoDia } from "@/lib/equipe/tipos";
import { Briefcase, Coffee, Gift, UserX, FileCheck, Palmtree, HeartPulse, Moon, type LucideIcon } from "lucide-react";

/** Cor + ícone + rótulo: o status nunca depende só da cor. */
export const ESTILO_DIA: Record<TipoDia, { classe: string; icone: LucideIcon }> = {
  trabalho: { classe: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200", icone: Briefcase },
  folga: { classe: "bg-brand-100 text-brand-800 dark:bg-brand-500/25 dark:text-brand-100", icone: Coffee },
  folga_compensatoria: { classe: "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200", icone: Gift },
  ausencia: { classe: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200", icone: UserX },
  ausencia_justificada: { classe: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300", icone: FileCheck },
  ferias: { classe: "bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-200", icone: Palmtree },
  afastamento: { classe: "bg-slate-200 text-slate-700 dark:bg-white/15 dark:text-gray-200", icone: HeartPulse },
  sem_expediente: { classe: "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-gray-400", icone: Moon },
};

export function SeloDia({ tipo, className }: { tipo: TipoDia; className?: string }) {
  const { classe, icone: Icone } = ESTILO_DIA[tipo];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium", classe, className)}>
      <Icone size={11} aria-hidden /> {ROTULO_DIA[tipo]}
    </span>
  );
}

export function Campo({ rotulo, children, className }: { rotulo: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label>{rotulo}</Label>
      {children}
    </div>
  );
}

export function Marcar({ nome, rotulo, marcado, valor }: { nome: string; rotulo: string; marcado?: boolean; valor?: number }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
      <input type="checkbox" name={nome} value={valor} defaultChecked={marcado} className="h-4 w-4 accent-brand-600" /> {rotulo}
    </label>
  );
}

export function Vazio({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-brand-200 py-8 text-center text-sm text-gray-500 dark:border-white/10 dark:text-gray-400">{children}</p>;
}

export function Titulo({ children, acoes }: { children: React.ReactNode; acoes?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="titulo-gradiente text-xl font-bold">{children}</h1>
      {acoes && <div className="nao-imprimir flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

export function AvisoMigracao() {
  return (
    <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-400/20">
      A Gestão de Equipe ainda não está ativa no banco. Falta aplicar as migrações{" "}
      <code className="font-mono">20261221_seguranca_perfil_usuario.sql</code> e <code className="font-mono">20261222_gestao_equipe.sql</code> no Supabase.
    </p>
  );
}
