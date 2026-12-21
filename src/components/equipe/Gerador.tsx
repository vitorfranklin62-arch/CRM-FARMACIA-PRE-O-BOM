"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Campo } from "./ui";
import { analisar, gerarEscala, type Viabilidade } from "@/lib/equipe/motor";
import { duracao, formatarData, somarDias } from "@/lib/equipe/datas";
import type { Alocacao, Colaborador, Contexto, Modelo } from "@/lib/equipe/tipos";

function Resumo({ r }: { r: Viabilidade }) {
  return (
    <div className="space-y-2 text-sm">
      {r.viavel ? (
        <p className="rounded-xl bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">A equipe atende a cobertura mínima em todos os turnos do período.</p>
      ) : (
        <div className="rounded-xl bg-amber-50 p-3 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
          <p className="font-semibold">Com a quantidade atual de funcionários, não será possível manter a cobertura mínima exigida em todos os turnos. Revise a equipe ou a distribuição dos horários.</p>
          <ul className="mt-1 list-disc pl-5">{r.alternativas.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}
      {r.problemas.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">{r.problemas.length} ponto(s) de atenção</summary>
          <ul className="rolagem-fina mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-gray-600 dark:text-gray-300">
            {r.problemas.map((p, i) => <li key={i}>{p.mensagem}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Gera a escala do período e permite aplicar ao rascunho (não publica nada). */
export function ModalGerar({ ctx, de, ate, existentes, ocupado, aplicar, fechar }: {
  ctx: Contexto; de: string; ate: string; existentes: Alocacao[]; ocupado: boolean;
  aplicar: (alocacoes: Alocacao[]) => void; fechar: () => void;
}) {
  const resultado = useMemo(() => analisar(ctx, de, ate, existentes), [ctx, de, ate, existentes]);
  return (
    <Modal open onClose={fechar} title={`Gerar escala · ${formatarData(de)} a ${formatarData(ate)}`} size="lg">
      <div className="space-y-3">
        <Resumo r={resultado} />
        <p className="text-xs text-gray-500">
          Substitui o rascunho deste período (férias, afastamentos, ausências e folgas compensatórias lançadas são mantidos). A equipe só vê depois da publicação.
        </p>
        <Button disabled={ocupado} onClick={() => aplicar(gerarEscala(ctx, de, ate, existentes).alocacoes)}>
          {ocupado ? "Aplicando…" : "Aplicar ao rascunho"}
        </Button>
      </div>
    </Modal>
  );
}

/** "E se?": testa quantidade de pessoas, horários e formato sem gravar nada. */
export function ModalSimulador({ ctx, de, fechar }: { ctx: Contexto; de: string; fechar: () => void }) {
  const [turnos, setTurnos] = useState(() => ctx.turnos.filter((t) => t.ativo).map((t) => ({ ...t, inicio: t.inicio.slice(0, 5), fim: t.fim.slice(0, 5), pessoas: 3 })));
  const [modelo, setModelo] = useState<Modelo>("5x2");
  const [jornada, setJornada] = useState(8.8);
  const [semana, setSemana] = useState(44);
  const [resultado, setResultado] = useState<Viabilidade | null>(null);

  function simular() {
    const colaboradores: Colaborador[] = turnos.flatMap((t) =>
      Array.from({ length: Math.min(30, Math.max(0, t.pessoas)) }, (_, i) => ({
        id: `sim-${t.id}-${i}`, usuario_id: null, nome: `Pessoa ${i + 1} (${t.nome})`, funcao: "Atendente", farmaceutico: ctx.config.exige_farmaceutico && i === 0,
        unidade: "", cor: "#000000", modelo, ciclo_trabalho: 5, ciclo_folga: 2, ciclo_inicio: de, jornada_diaria_min: Math.round(jornada * 60),
        carga_semanal_min: Math.round(semana * 60), turno_id: t.id, turno_fixo: true, folga_preferida: null, dias_indisponiveis: [], ativo: true,
      })),
    );
    setResultado(analisar({ ...ctx, turnos, colaboradores, afastamentos: [] }, de, somarDias(de, 27)));
  }
  const mudar = (i: number, campo: string, valor: string | number) => {
    setTurnos(turnos.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));
    setResultado(null);
  };

  return (
    <Modal open onClose={fechar} title="Simulador de equipe (4 semanas)" size="lg">
      <div className="space-y-3">
        {turnos.map((t, i) => (
          <fieldset key={t.id} className="grid grid-cols-4 gap-2">
            <legend className="mb-1 text-sm font-semibold">{t.nome}</legend>
            <Campo rotulo="Pessoas"><Input type="number" min="0" max="30" value={t.pessoas} onChange={(e) => mudar(i, "pessoas", +e.target.value)} /></Campo>
            <Campo rotulo="Mínimo"><Input type="number" min="0" value={t.minimo_pessoas} onChange={(e) => mudar(i, "minimo_pessoas", +e.target.value)} /></Campo>
            <Campo rotulo="Início"><Input type="time" value={t.inicio} onChange={(e) => mudar(i, "inicio", e.target.value)} /></Campo>
            <Campo rotulo="Fim"><Input type="time" value={t.fim} onChange={(e) => mudar(i, "fim", e.target.value)} /></Campo>
          </fieldset>
        ))}
        <div className="grid grid-cols-3 gap-2">
          <Campo rotulo="Formato">
            <Select value={modelo} onChange={(e) => { setModelo(e.target.value as Modelo); setResultado(null); }}>
              <option value="5x2">5x2</option><option value="6x1">6x1</option><option value="12x36">12x36</option>
            </Select>
          </Campo>
          <Campo rotulo="Horas/dia"><Input type="number" step="0.1" value={jornada} onChange={(e) => { setJornada(+e.target.value); setResultado(null); }} /></Campo>
          <Campo rotulo="Horas/semana"><Input type="number" step="0.5" value={semana} onChange={(e) => { setSemana(+e.target.value); setResultado(null); }} /></Campo>
        </div>
        <Button onClick={simular}>Simular</Button>
        {resultado && (
          <>
            <Resumo r={resultado} />
            <p className="text-xs text-gray-500">Simulação com {duracao(Math.round(semana * 60))} semanais por pessoa. Nada foi gravado.</p>
          </>
        )}
      </div>
    </Modal>
  );
}
