"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui/Field";
import { Campo } from "./ui";

export function CamposLancamento({ chave, colaboradores, inicial }: { chave: string; colaboradores: { id: string; nome: string }[]; inicial?: string }) {
  const [conta, setConta] = useState("horas");
  return (
    <div className="grid grid-cols-2 gap-3">
      {/* A chave impede lançamento em dobro por duplo clique ou reenvio. */}
      <input type="hidden" name="chave" value={chave} />
      <Campo rotulo="Funcionário" className="col-span-2">
        <Select name="colaborador_id" defaultValue={inicial} required>
          {colaboradores.map((c) => (
            <option key={c.id} value={c.id}>{c.nome}</option>
          ))}
        </Select>
      </Campo>
      <Campo rotulo="Conta">
        <Select name="conta" value={conta} onChange={(e) => setConta(e.target.value)}>
          <option value="horas">Horas</option>
          <option value="dias">Dias</option>
        </Select>
      </Campo>
      <Campo rotulo="Tipo">
        <Select name="sinal">
          <option value="credito">Crédito (a favor)</option>
          <option value="debito">Débito (a compensar)</option>
        </Select>
      </Campo>
      {conta === "horas" ? (
        <>
          <Campo rotulo="Horas"><Input type="number" name="horas" min="0" defaultValue="0" /></Campo>
          <Campo rotulo="Minutos"><Input type="number" name="minutos" min="0" max="59" defaultValue="0" /></Campo>
        </>
      ) : (
        <Campo rotulo="Dias" className="col-span-2"><Input type="number" name="dias" min="0.5" step="0.5" defaultValue="1" /></Campo>
      )}
      <Campo rotulo="Motivo" className="col-span-2"><Input name="motivo" required minLength={3} /></Campo>
      <Campo rotulo="Prazo para compensar (opcional)" className="col-span-2"><Input type="date" name="prazo" /></Campo>
    </div>
  );
}
