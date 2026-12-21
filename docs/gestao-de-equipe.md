# Gestão de Equipe

## Ativação (uma vez)

1. Supabase → projeto do CRM → **SQL Editor**.
2. Cole e execute `supabase/migrations/20261221_seguranca_perfil_usuario.sql`.
3. Cole e execute `supabase/migrations/20261222_gestao_equipe.sql`.
4. Publique o código. As duas migrações são aditivas e podem rodar de novo sem problema.

Publicar o código antes das migrações não quebra o CRM: a área mostra um aviso.

## Primeiros passos

1. **Configurações de escala**: conferir dias de funcionamento, turnos, mínimos, descanso e feriados.
2. **Configurações → Usuários**: criar o login de cada pessoa que usará o portal.
3. **Funcionários**: cadastrar e vincular o login. Para folga fixa, marcar o dia em “não pode trabalhar”.
4. **Escalas**: Gerar escala → conferir → Publicar. A equipe só enxerga o que foi publicado.

## Perfis

| Ação | Dona | Gerente | Funcionária |
|---|---|---|---|
| Escalas, funcionários, solicitações | sim | sim (não decide a própria) | não |
| Aprovar banco de horas/dias | sim | se a dona liberar | não |
| Estornar; regras da jornada | sim | não | não |
| Ver própria escala e saldo; pedir troca | sim | sim | sim |

Colegas veem apenas nome, função e horários publicados uns dos outros (necessário para trocas).

**Atenção:** um login de "funcionária" continua com o mesmo acesso ao restante do CRM (pedidos,
chat, clientes). Não existe ainda um perfil que acesse somente o portal.

## Regras do banco de horas

- Horas e dias são contas separadas; nada é convertido automaticamente.
- Folga regular, férias, afastamento e ausência nunca geram débito.
- Publicar uma folga compensatória baixa 1 dia; retirá-la devolve o dia.
- Nada é apagado: correção é estorno.

## Limites atuais

- Não há registro de ponto: relatórios mostram horas **previstas**.
- Notificações são internas (painel e portal); não há envio por WhatsApp nem lembrete de "folga amanhã".
- As regras trabalhistas padrão são referência; valide com a contabilidade.

## Testes

```bash
npm test
PGHOST=... PGUSER=postgres npm run test:sql   # banco local descartável
```
