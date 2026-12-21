"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  PackageSearch,
  MessageCircle,
  Users,
  Megaphone,
  FileText,
  Settings,
  Boxes,
  Store,
  ListChecks,
  CalendarClock,
  Activity,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LogoMark } from "@/components/ui/Logo";
import { useChatRealtime } from "@/components/chat/ChatRealtimeProvider";
import type { UsuarioRole } from "@/types/database";

const STORAGE_KEY = "precobom-sidebar-recolhida";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  donaOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, donaOnly: true },
  { href: "/pedidos", label: "Pedidos", icon: Package },
  { href: "/encomendas", label: "Encomendas", icon: PackageSearch },
  { href: "/tarefas", label: "Tarefas", icon: ListChecks },
  { href: "/equipe", label: "Gestão de Equipe", icon: CalendarClock },
  { href: "/chat", label: "Chat ao vivo", icon: MessageCircle },
  { href: "/produtos", label: "Produtos", icon: Boxes },
  { href: "/clientes", label: "Clientes", icon: Users },
  { href: "/campanhas", label: "Campanhas", icon: Megaphone, donaOnly: true },
  { href: "/vitrine", label: "Vitrine", icon: Store, donaOnly: true },
  { href: "/templates", label: "Templates", icon: FileText },
  { href: "/operacoes", label: "Operações da IA", icon: Activity, donaOnly: true },
  { href: "/configuracoes", label: "Configurações", icon: Settings, donaOnly: true },
];

export function Sidebar({ role }: { role: UsuarioRole }) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((item) => !item.donaOnly || role === "dona");
  const [recolhida, setRecolhida] = useState(false);
  const { conversasNaoLidas } = useChatRealtime();

  // Lê a preferência salva só depois de montar (evita divergir do HTML
  // renderizado no servidor, que sempre começa expandido).
  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) === "1") setRecolhida(true);
  }, []);

  function alternar() {
    setRecolhida((atual) => {
      const proximo = !atual;
      localStorage.setItem(STORAGE_KEY, proximo ? "1" : "0");
      return proximo;
    });
  }

  return (
    <aside
      className={cn(
        "hidden shrink-0 flex-col bg-gradient-to-b from-navy-900 via-navy-900 to-brand-800 transition-[width] duration-200 md:flex",
        recolhida ? "w-[68px]" : "w-60"
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2.5 border-b border-white/10 px-5 py-5",
          recolhida && "justify-center px-0"
        )}
      >
        <LogoMark size={34} />
        {!recolhida && (
          <div>
            <p className="text-[13px] font-semibold leading-tight tracking-wide text-white">Preço Bom</p>
            <p className="text-[10.5px] leading-tight text-white/60">Painel CRM</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 px-3 py-3">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              title={recolhida ? item.label : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-lg border-l-[3px] px-3 py-2.5 text-[13.5px] font-medium transition",
                recolhida && "justify-center px-0",
                active
                  ? "border-accent-400 bg-gradient-to-r from-accent-500/30 to-transparent font-semibold text-white shadow-brilho-acento"
                  : "border-transparent text-white/75 hover:bg-white/[0.08] hover:text-white"
              )}
            >
              <span className="relative shrink-0">
                <Icon size={18} className={cn("transition-colors", active ? "text-accent-300" : "text-white/60 group-hover:text-white")} />
                {item.href === "/chat" && conversasNaoLidas > 0 && recolhida && (
                  <span aria-hidden className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-navy-900" />
                )}
              </span>
              {!recolhida && item.label}
              {item.href === "/chat" && conversasNaoLidas > 0 && !recolhida && (
                <span
                  className="ml-auto rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold leading-5 text-white"
                  aria-label={`${conversasNaoLidas} conversas não lidas`}
                >
                  {conversasNaoLidas > 99 ? "99+" : conversasNaoLidas}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={alternar}
        title={recolhida ? "Expandir menu" : "Recolher menu"}
        className={cn(
          "flex items-center gap-2 border-t border-white/10 px-3 py-3 text-[13px] font-medium text-white/60 transition hover:bg-white/[0.06] hover:text-white",
          recolhida && "justify-center px-0"
        )}
      >
        {recolhida ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        {!recolhida && "Recolher"}
      </button>
    </aside>
  );
}
