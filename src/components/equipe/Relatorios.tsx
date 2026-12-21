"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Card } from "@/components/ui/Card";
import { Campo, Vazio } from "./ui";
import { exportar } from "@/lib/equipe/exportar";
import { RELATORIOS, montarRelatorio, type DadosRelatorio } from "@/lib/equipe/relatorios";

export function Relatorios({ dados }: { dados: DadosRelatorio }) {
  const [qual, setQual] = useState<keyof typeof RELATORIOS>("horas");
  const [pessoa, setPessoa] = useState("");
  const [turno, setTurno] = useState("");
  const [unidade, setUnidade] = useState("");
  const linhas = montarRelatorio(qual, dados, { pessoa, turno, unidade });
  const { ctx, de, ate } = dados;

  return (
    <div className="space-y-4">
      <form className="nao-imprimir grid grid-cols-2 gap-3 md:grid-cols-6" action="/equipe/relatorios">
        <Campo rotulo="De"><Input type="date" name="de" defaultValue={de} /></Campo>
        <Campo rotulo="Até"><Input type="date" name="ate" defaultValue={ate} /></Campo>
        <div className="flex items-end"><Button type="submit" variant="secondary">Filtrar período</Button></div>
        <Campo rotulo="Funcionário">
          <Select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
            <option value="">Todos</option>
            {ctx.colaboradores.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </Select>
        </Campo>
        <Campo rotulo="Turno">
          <Select value={turno} onChange={(e) => setTurno(e.target.value)}>
            <option value="">Todos</option>
            {ctx.turnos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </Select>
        </Campo>
        <Campo rotulo="Unidade">
          <Select value={unidade} onChange={(e) => setUnidade(e.target.value)}>
            <option value="">Todas</option>
            {Array.from(new Set(ctx.colaboradores.map((c) => c.unidade))).map((u) => <option key={u}>{u}</option>)}
          </Select>
        </Campo>
      </form>
      <div className="nao-imprimir flex flex-wrap items-center gap-2">
        <Select aria-label="Relatório" className="w-64" value={qual} onChange={(e) => setQual(e.target.value as keyof typeof RELATORIOS)}>
          {Object.entries(RELATORIOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Button size="sm" variant="ghost" onClick={() => exportar(`${qual}-${de}`, linhas, "xlsx")}>Excel</Button>
        <Button size="sm" variant="ghost" onClick={() => exportar(`${qual}-${de}`, linhas, "csv")}>CSV</Button>
        <Button size="sm" variant="ghost" onClick={() => window.print()}>Imprimir / PDF</Button>
      </div>
      <Card>
        <h2 className="mb-1 font-semibold">{RELATORIOS[qual]}</h2>
        <p className="mb-3 text-xs text-gray-500">
          {de.split("-").reverse().join("/")} a {ate.split("-").reverse().join("/")}. Horas vêm da escala publicada (previstas). O CRM não registra ponto, portanto não há horas efetivamente trabalhadas.
        </p>
        {linhas.length < 2 ? (
          <Vazio>Sem dados para estes filtros.</Vazio>
        ) : (
          <div className="rolagem-fina overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b-2 border-brand-100 dark:border-white/10">{linhas[0].map((h) => <th key={h} className="py-2 pr-4">{h}</th>)}</tr></thead>
              <tbody>
                {linhas.slice(1).map((l, i) => (
                  <tr key={i} className="border-b border-brand-50 dark:border-white/5">{l.map((v, j) => <td key={j} className="py-1.5 pr-4">{v}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
