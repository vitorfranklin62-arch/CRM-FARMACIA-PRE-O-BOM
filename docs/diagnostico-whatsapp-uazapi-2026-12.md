# Diagnóstico — WhatsApp "hibernado" no CRM (dez/2026)

## Causa raiz (comprovada)

A instância da Farmácia (`FARMACIA`, número da farmácia) **continua no servidor
antigo** da uazapi (`flycontrol.uazapi.com`), não no servidor da assinatura atual
(`conectflyapp.uazapi.com`).

| Verificação (03/12/2026, via n8n, só leitura) | Resultado |
|---|---|
| `GET flycontrol.uazapi.com/instance/status` com o token da Farmácia | 200 — `status: "hibernated"`, `connected: false`, `loggedIn: false`, `jid: null` |
| Última queda | 2026-10-28 15:47 UTC — `connection attempt canceled by API` |
| `GET conectflyapp.uazapi.com/instance/status` com o mesmo token | **401 Invalid token** (a instância não existe no servidor novo) |
| Webhooks da instância (servidor antigo) | 2 ativos (n8n `messages`, CRM `sender/messages_update`); último erro de entrega: falha de DNS ao resolver `*.lnuwza.easypanel.host` |
| Execuções do fluxo n8n "Farmácia Preço Bom - Receber Mensagem" | **nenhuma** no período guardado (as mensagens não chegam) |
| Monitor do servidor novo (painel FlyDelivery) | 9 aparelhos, **0 conectados**, 9 desconectados — e mesmo assim `saudavel: true` |

Conclusão: o CRM **mostrava o estado certo** (hibernado). O painel da uazapi mostra
"online" porque olha o **servidor novo**, onde a Farmácia nem tem instância.
"Servidor online" ≠ "WhatsApp conectado".

Referências ao servidor antigo que precisam mudar na migração:
- n8n "Farmácia Preço Bom - Receber Mensagem (WhatsApp/IA)" — 7 nós HTTP com
  `https://flycontrol.uazapi.com/...` + filtro `ignorar mensagem?` que compara o
  hash SHA-256 do token da instância antigo.
- Credencial n8n `UAZAPI Farmácia (token da instância)`.
- Variáveis do CRM no Easypanel: `UAIZAP_BASE_URL`, `UAIZAP_API_KEY`.
- n8n "Follow-up sem resposta" e "Tick das campanhas" usam a mesma instância.

## Plano de migração para o servidor novo (sem perder histórico)

O histórico (clientes, conversas, pedidos) fica no Supabase do CRM — trocar de
servidor uazapi não apaga nada.

1. Criar a instância `FARMACIA` no `conectflyapp.uazapi.com` (painel uazapi ou
   painel FlyDelivery) e copiar o **token da instância** (não o admin token).
2. Easypanel → app do CRM → Environment: `UAIZAP_BASE_URL=https://conectflyapp.uazapi.com`
   e `UAIZAP_API_KEY=<token novo>` → Deploy.
3. n8n → Credentials → `UAZAPI Farmácia (token da instância)` → colar o token novo.
4. Trocar as URLs `flycontrol.uazapi.com` → `conectflyapp.uazapi.com` nos fluxos da
   Farmácia e o hash do filtro `ignorar mensagem?` (feito pelo assistente via MCP).
5. CRM → Configurações → Conexão do WhatsApp → Gerar QR code → ler com o celular.
6. Configurar o webhook da instância nova (evento `messages`, excluir
   `wasSentByApi`) para o webhook de recebimento do n8n, e clicar em "ativar
   recibos de campanha" na tela de Campanhas.
7. Configurações → Diagnóstico da integração → Executar diagnóstico completo:
   tudo deve ficar verde.

Rollback: voltar as duas variáveis do Easypanel e a credencial do n8n para os
valores antigos; os fluxos do n8n têm histórico de versões.

## O que mudou no CRM

- Estados novos na tela: credenciais inválidas, servidor indisponível, erro de
  comunicação (antes viravam um erro genérico), e botão "Reativar conexão" para
  instância hibernada.
- Verificação automática a cada 60 s com a tela aberta (2→4→8→10 min se falhar).
- Leituras na uazapi com nova tentativa + espera crescente com jitter; escritas
  (conectar/desconectar) nunca são repetidas; circuit breaker de 30 s após 3
  quedas de rede; cache de 4 s que junta consultas simultâneas; trava contra
  clique duplo em "conectar".
- Centro de diagnóstico (`/api/configuracoes/uazapi/diagnostico`, só a dona,
  6/min): servidor, token, sessão, webhook (com último erro de entrega), n8n
  (`/healthz`), banco, última mensagem recebida/enviada e causa provável.

## Migração para conectflyapp.uazapi.com (03/12/2026)

Feito:
- n8n: fluxos "Receber Mensagem" (7 chamadas) e "Follow-up sem resposta" (1 chamada)
  agora usam `https://conectflyapp.uazapi.com`. O filtro `ignorar mensagem?` deixou de
  depender do hash do token antigo: confere o número dono da instância (o caminho do
  webhook continua secreto).
- n8n: monitor da Farmácia consulta o servidor novo e, com a instância conectada,
  cria/reativa só os webhooks DA INSTÂNCIA que faltarem (mensagens → n8n;
  `sender`/`messages_update` → CRM). Nunca mexe no webhook global.
- CRM: respostas HTML/não-JSON da uazapi viram erro claro (`lerCorpo`), e a tela
  nunca mostra HTML (`respostaSegura` + `semHtml`).
- Service worker (`public/sw.js`) não guarda cache: não é causa de tela antiga.
  O "Servidor consultado" vem só da variável `UAIZAP_BASE_URL` do Easypanel.

Depende do dono (o token nunca passa pelo chat nem pelo GitHub):
1. Painel conectflyapp → criar instância `farmacia-preco-bom` (se ainda não existir) → copiar o token dela.
2. n8n → Credentials → "UAZAPI Farmácia (token da instância)" → colar o token novo → Save.
3. Easypanel → CRM → Environment: `UAIZAP_BASE_URL=https://conectflyapp.uazapi.com`,
   `UAIZAP_API_KEY=<token novo>` → Save → Deploy.
4. CRM → Configurações → WhatsApp → Conectar → ler o QR code no celular da Farmácia.

## Troca de credenciais pelo painel (14/12/2026)

Causa raiz do `401 Invalid token` em `conectflyapp.uazapi.com`: o CRM continuava
mandando o token da instância do servidor ANTIGO (`flycontrol`), que não existe no
servidor novo. URL e token só podiam ser trocados nas variáveis do Easypanel + deploy.

Agora:
- Configurações → Conexão do WhatsApp → **Credenciais da uazapi**: URL + token da
  instância, botões *Salvar credenciais* e *Testar conexão*. Só a dona.
- O CRM só salva depois de `GET /instance/status` responder OK com a URL e o token
  juntos. Falhou → nada muda. Se o token colado for o Admin Token, a tela avisa.
- Token gravado cifrado (AES-256-GCM) na tabela `integracao_credenciais` (sem
  policies de RLS: só o servidor lê). A tela só mostra `••••1234`.
- Fonte única para TODAS as rotas (status, QR code, desconectar, diagnóstico,
  campanhas, avisos de pedido, opt-out e conferência do webhook `/api/webhooks/uazapi`):
  painel → variáveis de ambiente (reserva). Cache de 30 s, limpo ao salvar.
- Migração: `supabase/migrations/20261214_credenciais_integracao.sql`.

n8n (verificado em 14/12): "Receber Mensagem" usa `conectflyapp.uazapi.com` nos 6 nós
HTTP, todos com a credencial `UAZAPI Farmácia (token da instância)`. Essa credencial
precisa receber o MESMO token novo (o n8n não lê o token do CRM).

## Nova instância no painel Orkesio (16/12/2026)

A uazapi passou a se chamar **Orkesio** (painel `app.orkesio.com`). A assinatura
`conectflyapp` tem uma instância nova, "farmacia preço bom", criada em 16/12/2026.

Verificado em 16/12 (só leitura, `GET /instance/status` e `GET /webhook`):
- `https://conectflyapp.orkesio.dev` (URL nova) e `https://conectflyapp.uazapi.com`
  (legado) respondem 200 com o MESMO token e a mesma instância. Usar a URL nova.
- Token da instância válido; estado `disconnected` (falta ler o QR code).
- Nenhum webhook cadastrado ainda na instância.
- O CRM não depende do domínio: aceita qualquer `https://` e lê o mesmo formato.

Passos (dono, o token não vai para o GitHub):
1. CRM → Configurações → Conexão do WhatsApp → Credenciais: URL
   `https://conectflyapp.orkesio.dev` + token principal da instância → Salvar.
2. Mesma tela → Gerar QR code → ler com o WhatsApp do celular da farmácia.
3. n8n → Credentials → "UAZAPI Farmácia (token da instância)" → colar o mesmo token.
4. Campanhas → "Ativar recibos de campanha"; o monitor do n8n cria o webhook de
   mensagens quando a instância conecta.
5. Configurações → Diagnóstico da integração → tudo verde.

## Monitor, reparo do webhook e alerta do Chat (21/12/2026)

Auditoria de acessos desta data: sem acesso ao n8n, ao Supabase de produção
(`fmujfsbkrliyiltvdvts`: o MCP nega permissão e o MCP de proxy falha) e sem o token
da instância. Por isso a **causa raiz não foi comprovada**; o que foi feito é
o que o CRM precisa para se auto-diagnosticar e se reparar.

Novo no CRM (nada disso altera dados de clientes nem manda mensagem):
- `N8N_MENSAGEM_WEBHOOK_URL` (Easypanel): URL de **produção** do webhook do n8n.
  Rejeita `/webhook-test/`, http e caminhos fora de `/webhook/`.
- Diagnóstico: o item "Webhook" agora confere o DESTINO (ausente, desativado,
  sem `messages`, URL de teste, URL diferente) e tem o botão **Reparar webhook**
  (só a dona). O reparo cria/atualiza só o webhook do n8n, com `wasSentByApi`
  excluído (evita eco da própria IA); outros webhooks não são tocados.
- Monitor `POST /api/automacoes/monitor-integracao` (importar
  `n8n/monitor-integracao.json`, a cada 5 min, mesma credencial do tick). Guarda
  o estado em `configuracoes.integracao_saude` e, com a instância **conectada**,
  recria o webhook que sumiu — no máx. 3 vezes/hora e 5 min entre tentativas.
- Chat: aviso discreto quando o monitor confirma falha (≤30 min) ou quando há
  silêncio ≥2h em horário comercial (seg–sáb, 8h–20h Bahia) com volume
  histórico ≥1 msg/h. Ausência de mensagem sozinha não é tratada como falha.

Pendências que dependem de acesso: n8n (proteger o webhook de entrada conferindo
o `token` da instância, retry nos nós do Supabase, credencial com token novo),
leitura do QR code, e testes de ponta a ponta com número de teste.
Rollback: reverter o PR; remover a variável e desativar o fluxo do monitor.

## Causa raiz comprovada (21/12/2026)

Evidências (n8n + Supabase de produção, só leitura):
- Instância "farmácia preço bom" **conectada** (`loggedIn: true`, número final 3083) e token do n8n válido em `conectflyapp.uazapi.com`.
- `GET /webhook` devolveu **corpo `null`** → a instância não tinha **nenhum** webhook.
- Última mensagem de cliente no banco: 26/11/2026; zero execuções do fluxo "Receber Mensagem".
- O monitor do n8n (criado em 03/12) só recriava webhooks se `Array.isArray(body)`; como a uazapi responde `null` (e não `[]`) quando não há webhook, ele **nunca criou** — e também nunca avisou "sem webhook". O mesmo erro existia no monitor do CRM (corrigido).

Correção: monitor do n8n passou a tratar `null` como lista vazia; ao rodar, criou os 2 webhooks da instância (n8n `messages` + CRM `sender/messages_update`). Minutos depois: execuções do fluxo com sucesso e mensagens gravadas no banco.
Rollback do n8n: restaurar a versão `8ea40cff-cb6d-4792-b36b-7b298710ff3a` do fluxo do monitor.
