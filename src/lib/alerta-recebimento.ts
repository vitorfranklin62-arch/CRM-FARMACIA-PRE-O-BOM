/**
 * Alerta do Chat: "parece que as mensagens pararam de chegar".
 * Função pura. Ausência de mensagem, sozinha, NÃO prova desconexão — por isso
 * só avisa (a) quando o monitor confirmou uma falha recente, ou (b) quando o
 * silêncio é incomum para o horário e para o volume histórico da farmácia.
 */
export type SaudeMonitor = {
  verificadoEm: string;
  /** Falhas confirmadas pelo monitor (ids: sessao, webhook, n8n, instancia...). */
  falhas: string[];
};

export type EntradaAlerta = {
  agora: Date;
  ultimaRecebidaEm: string | null;
  /** Mensagens de cliente nos últimos 14 dias. */
  recebidas14d: number;
  saude: SaudeMonitor | null;
};

export type Alerta = { tipo: "confirmado" | "suspeita"; mensagem: string };

const NOMES: Record<string, string> = {
  servidor: "o servidor da uazapi não responde",
  instancia: "o token da instância foi recusado",
  sessao: "o WhatsApp está desconectado",
  webhook: "o webhook que leva as mensagens ao n8n não está correto",
  n8n: "o n8n não responde",
  banco: "o banco de dados não responde",
};

/** Horário de Salvador/Bahia (UTC-3, sem horário de verão). */
function horaLocal(d: Date): { hora: number; domingo: boolean } {
  const local = new Date(d.getTime() - 3 * 3_600_000);
  return { hora: local.getUTCHours(), domingo: local.getUTCDay() === 0 };
}

export function avaliarAlertaRecebimento({ agora, ultimaRecebidaEm, recebidas14d, saude }: EntradaAlerta): Alerta | null {
  if (saude && agora.getTime() - new Date(saude.verificadoEm).getTime() <= 30 * 60_000) {
    const motivos = saude.falhas.map((f) => NOMES[f]).filter(Boolean);
    if (motivos.length) {
      return { tipo: "confirmado", mensagem: `Atenção: ${motivos[0]}. As mensagens podem não estar chegando. Verifique a integração do WhatsApp.` };
    }
  }

  const { hora, domingo } = horaLocal(agora);
  if (domingo || hora < 8 || hora >= 20) return null;

  // Volume típico por hora comercial (12h × 6 dias × 2 semanas ≈ 144h). Sem histórico, não alarma.
  const porHora = recebidas14d / 144;
  if (porHora < 1 || !ultimaRecebidaEm) return null;

  const silencioH = (agora.getTime() - new Date(ultimaRecebidaEm).getTime()) / 3_600_000;
  if (silencioH >= 2) {
    return { tipo: "suspeita", mensagem: `Atenção: nenhuma mensagem foi recebida nas últimas ${Math.floor(silencioH)} horas, o que é incomum para este horário. Verifique a integração do WhatsApp.` };
  }
  return null;
}
