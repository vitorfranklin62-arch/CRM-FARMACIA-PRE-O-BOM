"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { Resultado } from "@/app/(app)/equipe/actions";

export function ListaProblemas({ erro, problemas }: Resultado) {
  if (!erro) return null;
  return (
    <div role="alert" className="rounded-xl bg-accent-50 p-3 text-sm text-accent-700 dark:bg-accent-500/15 dark:text-accent-300">
      <p className="font-medium">{erro}</p>
      {problemas && (
        <ul className="rolagem-fina mt-1 max-h-40 list-disc overflow-y-auto pl-5">
          {problemas.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Executa uma ação do servidor com estado de carregamento e erro. */
export function useAcao() {
  const [resultado, setResultado] = useState<Resultado>({});
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();
  function executar(acao: () => Promise<Resultado>, aoTerminar?: () => void) {
    iniciar(async () => {
      let r: Resultado;
      try {
        r = await acao();
      } catch {
        r = { erro: "Falha de comunicação. Verifique a internet e tente novamente." };
      }
      setResultado(r);
      if (!r.erro) {
        router.refresh();
        aoTerminar?.();
      }
    });
  }
  return { executar, ocupado, resultado, limpar: () => setResultado({}) };
}

export function Formulario({
  acao,
  children,
  botao = "Salvar",
  aoConcluir,
  manter = false,
}: {
  acao: (f: FormData) => Promise<Resultado>;
  children: React.ReactNode;
  botao?: string;
  aoConcluir?: () => void;
  /** Mantém os valores na tela depois de salvar (formulários de edição). */
  manter?: boolean;
}) {
  const { executar, ocupado, resultado } = useAcao();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        executar(
          () => acao(new FormData(form)),
          () => {
            if (aoConcluir) aoConcluir();
            else if (!manter) form.reset();
          },
        );
      }}
    >
      {children}
      <ListaProblemas {...resultado} />
      <Button type="submit" disabled={ocupado}>
        {ocupado ? "Salvando…" : botao}
      </Button>
    </form>
  );
}

export function ModalForm({
  titulo,
  rotulo,
  acao,
  children,
  variante = "primary",
}: {
  titulo: string;
  rotulo: React.ReactNode;
  acao: (f: FormData) => Promise<Resultado>;
  children: React.ReactNode;
  variante?: "primary" | "secondary" | "ghost";
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button size="sm" variant={variante} onClick={() => setAberto(true)}>
        {rotulo}
      </Button>
      <Modal open={aberto} onClose={() => setAberto(false)} title={titulo}>
        <Formulario acao={acao} aoConcluir={() => setAberto(false)}>
          {children}
        </Formulario>
      </Modal>
    </>
  );
}

/** Botão de um clique, com confirmação ou pergunta opcional. */
export function BotaoAcao({
  acao,
  children,
  confirmar,
  perguntar,
  variante = "secondary",
}: {
  acao: (resposta: string, ciente: boolean) => Promise<Resultado>;
  children: React.ReactNode;
  confirmar?: string;
  perguntar?: string;
  variante?: "primary" | "secondary" | "danger" | "ghost" | "success";
}) {
  const { executar, ocupado, resultado } = useAcao();
  const [resposta, setResposta] = useState("");

  function clicar() {
    let texto = "";
    if (perguntar) {
      const r = window.prompt(perguntar);
      if (r === null) return;
      texto = r;
    } else if (confirmar && !window.confirm(confirmar)) return;
    setResposta(texto);
    executar(() => acao(texto, false));
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button size="sm" variant={variante} disabled={ocupado} onClick={clicar}>
        {ocupado ? "Aguarde…" : children}
      </Button>
      <ListaProblemas {...resultado} />
      {/* Conflitos que o gestor pode assumir conscientemente. */}
      {resultado.erro === "A aprovação causa estes conflitos." && (
        <Button size="sm" variant="danger" disabled={ocupado} onClick={() => executar(() => acao(resposta, true))}>
          Aprovar mesmo assim
        </Button>
      )}
    </span>
  );
}
