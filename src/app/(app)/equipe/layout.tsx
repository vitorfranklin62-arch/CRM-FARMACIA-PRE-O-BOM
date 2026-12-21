import { requireUser } from "@/lib/auth";
import { Abas } from "@/components/equipe/Abas";

export const dynamic = "force-dynamic";

export default async function EquipeLayout({ children }: { children: React.ReactNode }) {
  const usuario = await requireUser();
  return (
    <div className="space-y-5">
      <Abas gestor={usuario.role !== "funcionaria"} />
      {children}
    </div>
  );
}
