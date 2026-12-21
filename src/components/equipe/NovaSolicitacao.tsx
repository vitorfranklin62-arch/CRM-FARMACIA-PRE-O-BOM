"use client";

import { useState } from "react";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Campo } from "./ui";
import { ModalForm } from "./Acoes";
import { TIPOS_SOLICITACAO, type TipoSolicitacao } from "@/lib/equipe/tipos";
import { curta, formatarDataLonga } from "@/lib/equipe/datas";
import { criarSolicitacao } from "@/app/(app)/equipe/actions";

export type DiaColega = { colaborador_id: string; nome: string; funcao: string; data: string; tipo: string; inicio: string | null; fim: string | null };

function Campos({ eu, escala }: { eu: string; escala: DiaColega[] }) {
  const [tipo, setTipo] = useState<TipoSolicitacao>("troca");
  const [data, setData] = useState("");
  const [colega, setColega] = useState("");
  const [dataColega, setDataColega] = useState("");
  const trocavel = (d: DiaColega) => d.tipo === "trabalho" || d.tipo === "folga";
  const descrever = (d: DiaColega) => `${formatarDataLonga(d.data)} · ${d.tipo === "folga" ? "folga" : `${curta(d.inicio)}–${curta(d.fim)}`}`;
  const meus = escala.filter((d) => d.colaborador_id === eu && trocavel(d));
  const funcao = escala.find((d) => d.colaborador_id === eu)?.funcao.toLowerCase();
  const colegas = new Map(escala.filter((d) => d.colaborador_id !== eu && d.funcao.toLowerCase() === funcao).map((d) => [d.colaborador_id, d.nome]));
  const dele = escala.filter((d) => d.colaborador_id === colega && trocavel(d));
  const precisaHorario = tipo === "alteracao_horario";

  return (
    <>
      <Campo rotulo="O que você precisa?">
        <Select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoSolicitacao)}>
          {Object.entries(TIPOS_SOLICITACAO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </Select>
      </Campo>
      {tipo === "troca" ? (
        <>
          <Campo rotulo="Meu dia">
            <Select name="data" required value={data} onChange={(e) => setData(e.target.value)}>
              <option value="">Escolha</option>
              {meus.map((d) => <option key={d.data} value={d.data}>{descrever(d)}</option>)}
            </Select>
          </Campo>
          <Campo rotulo="Colega da mesma função">
            <Select name="colega_id" required value={colega} onChange={(e) => { setColega(e.target.value); setDataColega(""); }}>
              <option value="">Escolha</option>
              {Array.from(colegas).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
            </Select>
          </Campo>
          <Campo rotulo="Dia proposto (deixe igual para trocar só o turno)">
            <Select name="data_colega" value={dataColega} onChange={(e) => setDataColega(e.target.value)}>
              <option value="">Mesmo dia</option>
              {dele.filter((d) => d.data !== data).map((d) => <option key={d.data} value={d.data}>{descrever(d)}</option>)}
            </Select>
          </Campo>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo={tipo === "ferias" ? "Início" : "Data"}><Input type="date" name="data" required /></Campo>
          {tipo === "ferias" && <Campo rotulo="Fim"><Input type="date" name="data_fim" required /></Campo>}
          {(tipo === "uso_banco_horas" || tipo === "compensacao_horas") && <Campo rotulo="Quantas horas"><Input type="number" name="horas" min="0.25" step="0.25" required /></Campo>}
          {precisaHorario && (
            <>
              <Campo rotulo="Nova entrada"><Input type="time" name="inicio" required /></Campo>
              <Campo rotulo="Nova saída"><Input type="time" name="fim" required /></Campo>
            </>
          )}
        </div>
      )}
      <Campo rotulo="Motivo (opcional, sem dados de saúde)"><Textarea name="motivo" rows={2} maxLength={500} /></Campo>
    </>
  );
}

export function NovaSolicitacao({ eu, escala }: { eu: string; escala: DiaColega[] }) {
  return (
    <ModalForm titulo="Nova solicitação" rotulo="Nova solicitação" acao={criarSolicitacao}>
      <Campos eu={eu} escala={escala} />
    </ModalForm>
  );
}
