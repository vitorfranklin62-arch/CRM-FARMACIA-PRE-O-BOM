"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ABAS_GESTOR = [
  ["/equipe", "Visão geral"],
  ["/equipe/escalas", "Escalas"],
  ["/equipe/funcionarios", "Funcionários"],
  ["/equipe/banco", "Banco de horas"],
  ["/equipe/folgas", "Folgas"],
  ["/equipe/solicitacoes", "Solicitações"],
  ["/equipe/relatorios", "Relatórios"],
  ["/equipe/configuracoes", "Configurações"],
  ["/equipe/meu", "Meu espaço"],
];

export function Abas({ gestor }: { gestor: boolean }) {
  const caminho = usePathname();
  if (!gestor) return null;
  return (
    <nav aria-label="Gestão de Equipe" className="nao-imprimir rolagem-fina -mx-1 flex gap-1 overflow-x-auto pb-1">
      {ABAS_GESTOR.map(([href, rotulo]) => (
        <Link
          key={href}
          href={href}
          aria-current={caminho === href ? "page" : undefined}
          className={cn(
            "whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition",
            caminho === href ? "bg-gradiente-marca text-white shadow-brilho-marca" : "text-gray-600 hover:bg-brand-50 dark:text-gray-300 dark:hover:bg-white/10",
          )}
        >
          {rotulo}
        </Link>
      ))}
    </nav>
  );
}
