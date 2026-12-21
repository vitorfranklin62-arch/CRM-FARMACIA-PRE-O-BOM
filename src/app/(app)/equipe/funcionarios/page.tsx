import { requireGestor } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Input, Select } from "@/components/ui/Field";
import { AvisoMigracao, Campo, Marcar, Titulo, Vazio } from "@/components/equipe/ui";
import { ModalForm } from "@/components/equipe/Acoes";
import { carregarContexto } from "@/lib/equipe/dados";
import { DIAS_CURTOS, duracao } from "@/lib/equipe/datas";
import type { Colaborador, Turno } from "@/lib/equipe/tipos";
import { salvarColaborador } from "../actions";

function Campos({ c, turnos, usuarios }: { c?: Colaborador; turnos: Turno[]; usuarios: { id: string; nome: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <input type="hidden" name="id" value={c?.id ?? ""} />
      <Campo rotulo="Nome" className="col-span-2">
        <Input name="nome" defaultValue={c?.nome} required />
      </Campo>
      <Campo rotulo="Login de acesso ao portal" className="col-span-2">
        <Select name="usuario_id" defaultValue={c?.usuario_id ?? ""}>
          <option value="">Sem acesso ao portal</option>
          {usuarios.map((u) => (
            <option key={u.id} value={u.id}>{u.nome}</option>
          ))}
        </Select>
      </Campo>
      <Campo rotulo="Função">
        <Input name="funcao" defaultValue={c?.funcao ?? "Atendente"} required />
      </Campo>
      <Campo rotulo="Unidade">
        <Input name="unidade" defaultValue={c?.unidade ?? "Loja principal"} required />
      </Campo>
      <Campo rotulo="Formato da escala">
        <Select name="modelo" defaultValue={c?.modelo ?? "5x2"}>
          <option value="5x2">5x2</option>
          <option value="6x1">6x1</option>
          <option value="12x36">12x36</option>
          <option value="personalizado">Personalizado (ciclo)</option>
        </Select>
      </Campo>
      <Campo rotulo="Turno preferido">
        <Select name="turno_id" defaultValue={c?.turno_id ?? ""}>
          <option value="">Sem preferência</option>
          {turnos.map((t) => (
            <option key={t.id} value={t.id}>{t.nome}</option>
          ))}
        </Select>
      </Campo>
      <Campo rotulo="Horas por dia (sem intervalo)">
        <Input name="jornada_horas" type="number" step="0.01" min="1" max="12" defaultValue={c ? +(c.jornada_diaria_min / 60).toFixed(2) : 8.8} required />
      </Campo>
      <Campo rotulo="Horas por semana (contrato)">
        <Input name="carga_horas" type="number" step="0.01" min="1" max="84" defaultValue={c ? +(c.carga_semanal_min / 60).toFixed(2) : 44} required />
      </Campo>
      <Campo rotulo="Ciclo: dias de trabalho">
        <Input name="ciclo_trabalho" type="number" min="1" max="30" defaultValue={c?.ciclo_trabalho ?? 5} />
      </Campo>
      <Campo rotulo="Ciclo: dias de folga">
        <Input name="ciclo_folga" type="number" min="0" max="30" defaultValue={c?.ciclo_folga ?? 2} />
      </Campo>
      <Campo rotulo="Início do ciclo (12x36 e personalizado)">
        <Input name="ciclo_inicio" type="date" defaultValue={c?.ciclo_inicio ?? ""} />
      </Campo>
      <Campo rotulo="Folga preferida">
        <Select name="folga_preferida" defaultValue={c?.folga_preferida ?? ""}>
          <option value="">Sem preferência</option>
          {DIAS_CURTOS.map((d, i) => (
            <option key={d} value={i}>{d}</option>
          ))}
        </Select>
      </Campo>
      <fieldset className="col-span-2">
        <legend className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">Dias em que NÃO pode trabalhar (use para folga fixa)</legend>
        <div className="flex flex-wrap gap-3">
          {DIAS_CURTOS.map((d, i) => (
            <Marcar key={d} nome="dias_indisponiveis" valor={i} rotulo={d} marcado={c?.dias_indisponiveis.includes(i)} />
          ))}
        </div>
      </fieldset>
      <Campo rotulo="Cor no calendário">
        <Input name="cor" type="color" defaultValue={c?.cor ?? "#3A57B3"} className="h-10 p-1" />
      </Campo>
      <div className="flex flex-col justify-end gap-2">
        <Marcar nome="farmaceutico" rotulo="Farmacêutico(a)" marcado={c?.farmaceutico} />
        <Marcar nome="turno_fixo" rotulo="Turno fixo" marcado={c?.turno_fixo ?? true} />
        <Marcar nome="ativo" rotulo="Ativo" marcado={c?.ativo ?? true} />
      </div>
    </div>
  );
}

export default async function FuncionariosPage() {
  await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  // A RLS de `usuarios` só mostra o próprio registro pra gerente; a checagem acima autoriza.
  const { data } = await createServiceClient().from("usuarios").select("id, nome").eq("ativo", true).order("nome");
  const usuarios = data ?? [];
  const vinculados = new Set(ctx.colaboradores.map((c) => c.usuario_id));
  const livres = (c?: Colaborador) => usuarios.filter((u) => !vinculados.has(u.id) || u.id === c?.usuario_id);
  const turno = new Map(ctx.turnos.map((t) => [t.id, t.nome]));

  return (
    <div className="space-y-4">
      <Titulo
        acoes={
          <ModalForm titulo="Novo funcionário" rotulo="Novo funcionário" acao={salvarColaborador}>
            <Campos turnos={ctx.turnos} usuarios={livres()} />
          </ModalForm>
        }
      >
        Funcionários
      </Titulo>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Para dar acesso ao portal, crie antes o login em Configurações → Usuários. Funcionário não é apagado: desmarque “Ativo” e o histórico fica preservado.
      </p>
      {ctx.colaboradores.length === 0 ? (
        <Vazio>Nenhum funcionário cadastrado.</Vazio>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ctx.colaboradores.map((c) => (
            <Card key={c.id} className="p-4">
              <div className="flex items-start gap-3">
                <span aria-hidden className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: c.cor }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-gray-900 dark:text-white">{c.nome}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {c.funcao} · {c.modelo} · {duracao(c.carga_semanal_min)}/semana
                    <br />
                    {turno.get(c.turno_id ?? "") ?? "Sem turno fixo"} · {c.unidade}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant={c.ativo ? "green" : "gray"}>{c.ativo ? "Ativo" : "Inativo"}</Badge>
                    {c.farmaceutico && <Badge variant="purple">Farmacêutico(a)</Badge>}
                    {c.usuario_id && <Badge variant="blue">Usa o portal</Badge>}
                    <ModalForm titulo={`Editar ${c.nome}`} rotulo="Editar" variante="ghost" acao={salvarColaborador}>
                      <Campos c={c} turnos={ctx.turnos} usuarios={livres(c)} />
                    </ModalForm>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
