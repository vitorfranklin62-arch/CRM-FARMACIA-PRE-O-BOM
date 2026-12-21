import { requireGestor } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input, Textarea } from "@/components/ui/Field";
import { AvisoMigracao, Campo, Marcar, Titulo } from "@/components/equipe/ui";
import { BotaoAcao, Formulario, ModalForm } from "@/components/equipe/Acoes";
import { carregarContexto, db } from "@/lib/equipe/dados";
import { DIAS_CURTOS, formatarData, hoje } from "@/lib/equipe/datas";
import type { Turno } from "@/lib/equipe/tipos";
import { excluirRegistro, salvarComunicado, salvarConfig, salvarFeriado, salvarTurno } from "../actions";

function CamposTurno({ t }: { t?: Turno }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <input type="hidden" name="id" value={t?.id ?? ""} />
      <Campo rotulo="Nome" className="col-span-2"><Input name="nome" defaultValue={t?.nome} required /></Campo>
      <Campo rotulo="Início"><Input type="time" name="inicio" defaultValue={t?.inicio.slice(0, 5) ?? "08:00"} required /></Campo>
      <Campo rotulo="Fim"><Input type="time" name="fim" defaultValue={t?.fim.slice(0, 5) ?? "17:48"} required /></Campo>
      <Campo rotulo="Intervalo (min)"><Input type="number" name="intervalo_min" min="0" max="180" defaultValue={t?.intervalo_min ?? 60} /></Campo>
      <Campo rotulo="Ordem"><Input type="number" name="ordem" min="0" max="99" defaultValue={t?.ordem ?? 3} /></Campo>
      <Campo rotulo="Mínimo de pessoas"><Input type="number" name="minimo_pessoas" min="0" defaultValue={t?.minimo_pessoas ?? 1} /></Campo>
      <Campo rotulo="Mínimo de farmacêuticos"><Input type="number" name="minimo_farmaceuticos" min="0" defaultValue={t?.minimo_farmaceuticos ?? 0} /></Campo>
      <Marcar nome="ativo" rotulo="Ativo" marcado={t?.ativo ?? true} />
    </div>
  );
}

export default async function ConfiguracoesEscalaPage() {
  const usuario = await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const s = await db();
  const { data: comunicados } = await s.from("equipe_comunicados").select("*").order("criado_em", { ascending: false }).limit(10);
  const c = ctx.config;

  return (
    <div className="space-y-5">
      <Titulo>Configurações de escala</Titulo>
      <Card comFaixa>
        <CardHeader
          title="Regras da jornada"
          description="Valores iniciais de referência. Valide com a contabilidade ou o responsável trabalhista antes de usar."
        />
        {usuario.role === "dona" ? (
          <Formulario acao={salvarConfig} aoConcluir={() => {}}>
            <div className="flex flex-wrap gap-3">
              {DIAS_CURTOS.map((d, i) => (
                <Marcar key={d} nome="dias_funcionamento" valor={i} rotulo={d} marcado={c.dias_funcionamento.includes(i)} />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Campo rotulo="Abre"><Input type="time" name="abertura" defaultValue={c.abertura} required /></Campo>
              <Campo rotulo="Fecha"><Input type="time" name="fechamento" defaultValue={c.fechamento} required /></Campo>
              <Campo rotulo="Descanso entre jornadas (h)"><Input type="number" step="0.5" name="descanso_horas" defaultValue={c.descanso_minimo_min / 60} /></Campo>
              <Campo rotulo="Máx. dias seguidos"><Input type="number" name="max_dias_consecutivos" defaultValue={c.max_dias_consecutivos} /></Campo>
              <Campo rotulo="Intervalo mínimo (min, jornada acima de 6h)"><Input type="number" name="intervalo_minimo_min" defaultValue={c.intervalo_minimo_min} /></Campo>
            </div>
            <div className="flex flex-col gap-2">
              <Marcar nome="exige_farmaceutico" rotulo="Exigir farmacêutico(a) em todos os turnos" marcado={c.exige_farmaceutico} />
              <Marcar nome="gerente_pode_aprovar_banco" rotulo="Gerente pode aprovar lançamentos de banco (nunca os próprios)" marcado={c.gerente_pode_aprovar_banco} />
            </div>
          </Formulario>
        ) : (
          <p className="text-sm text-gray-500">Somente a dona altera as regras da jornada.</p>
        )}
      </Card>

      <Card>
        <CardHeader title="Turnos" action={<ModalForm titulo="Novo turno" rotulo="Novo turno" acao={salvarTurno}><CamposTurno /></ModalForm>} />
        <ul className="divide-y divide-brand-50 dark:divide-white/5">
          {ctx.turnos.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>
                <b>{t.nome}</b> · {t.inicio.slice(0, 5)}–{t.fim.slice(0, 5)} · mínimo {t.minimo_pessoas}
                {!t.ativo && " · inativo"}
              </span>
              <ModalForm titulo={`Turno ${t.nome}`} rotulo="Editar" variante="ghost" acao={salvarTurno}><CamposTurno t={t} /></ModalForm>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Feriados" />
          <Formulario acao={salvarFeriado} botao="Adicionar">
            <div className="grid grid-cols-2 gap-3">
              <Input type="date" name="data" aria-label="Data" required />
              <Input name="nome" placeholder="Nome do feriado" required />
            </div>
            <Marcar nome="loja_abre" rotulo="A loja abre neste dia" />
          </Formulario>
          <ul className="mt-3 space-y-1 text-sm">
            {ctx.feriados.filter((f) => f.data >= hoje()).map((f) => (
              <li key={f.data} className="flex items-center justify-between">
                <span>{formatarData(f.data)}/{f.data.slice(0, 4)} · {f.nome} · {f.loja_abre ? "abre" : "fechada"}</span>
                <BotaoAcao variante="ghost" confirmar="Remover o feriado?" acao={excluirRegistro.bind(null, "feriados", f.data)}>Remover</BotaoAcao>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Comunicados" description="Aparecem no portal de cada funcionário." />
          <Formulario acao={salvarComunicado} botao="Publicar comunicado">
            <Input name="titulo" placeholder="Título" required />
            <Textarea name="texto" rows={3} placeholder="Mensagem" required />
          </Formulario>
          <ul className="mt-3 space-y-1 text-sm">
            {(comunicados ?? []).map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{m.titulo}</span>
                <BotaoAcao variante="ghost" confirmar="Remover o comunicado?" acao={excluirRegistro.bind(null, "equipe_comunicados", m.id)}>Remover</BotaoAcao>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
