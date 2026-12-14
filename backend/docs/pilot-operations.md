# Operação do piloto: sequência e bloqueios

Este runbook descreve operação e bloqueios do piloto. Migrations já aplicadas no
desenvolvimento não publicam serviços nem liberam mainnet. Estado e ações humanas
vigentes ficam no [tasks.md](../../openspec/changes/launch-approved-company-usdc-pilot/tasks.md).

## Preparação e deploy

1. Validar backup e restauração com o procedimento existente em `operations.md`,
   incluindo `npm run backup:verify-local` com TEST_DATABASE_URL loopback. Não
   restaurar sobre o runtime. Inventário JSON de credenciais não é dump do banco.
2. Executar `npm ci`, geração Prisma, `npm run check`, `npm run build` e testes no
   backend. Para integração use `npm run test:db:up` e `npm run test:integration:local`;
   o script recusa destino remoto e não altera seu `.env`.
3. Aplicar `npm run db:deploy` somente no destino de deploy explicitamente escolhido,
   após backup. A migration de admissão coloca empresas anteriores em PENDING.
   Preservar histórico; não executar seed/reset de teste no Supabase.
4. Configurar ambiente da API, role runtime restrita e origem pública correta.
   Reaplicar `sql/security.sql` depois das migrations: preserva o consumo restrito
   de aprovações por email, sem permitir ao runtime concedê-las/revogá-las.
   `GET /health` é liveness; readiness depende de banco/Auth/worker/RPC funcionando.
5. Configurar build do frontend com as três variáveis `VITE_*` públicas descritas
   em `frontend/docs/auth-pilot.md`. O fallback SPA deve atender URLs de Auth e
   `/app`, além de `/demo`. Sem segredos de servidor no bundle.
6. Configurar SMTP Brevo e callbacks de Auth conforme `brevo-email.md`. A validação
   estrutural local não substitui entrega externa e os dois consumidores são separados.
7. Configurar scheduler existente da rota `POST /internal/workers/payments/run`
   usando Bearer `WORKER_SECRET`, nunca JWT de ADMIN; verificar execução periódica
   com orçamento/lease válidos e sem trabalho destacado depois da resposta.

## Admissão e identidade

Nova conta confirma email antes do cadastro da empresa. Sem aceite, fica PENDING
e consulta seu estado em `/app`. Com email previamente aceito, já nasce APPROVED.
Um email corresponde a uma única empresa. O operador decide uma vez com a CLI em
`company-admission.md`, usando credencial privada `OPERATOR_DATABASE_URL`.
Somente empresas explicitamente aprovadas operam. JWT ADMIN não aprova plataforma.
Repetir um comando já aplicado não gera outra notificação lógica.

Comandos privados em backend: `npm run company:admission -- --list` e
`npm run company:admission -- --list-approvals` são consultas. A decisão
`--action approve --email ... --operator ... --reason ...` aprova PENDING existente
ou reserva aceite para cadastro futuro; não exige outra decisão por UUID.
`suspend --email` bloqueia acesso existente; `revoke-preapproval --email` somente
retira reserva ainda não usada. Reativação é outra decisão explícita auditada.

## Tesouraria e financiamento

O contrato futuro exige administrador como controlador e signer revogável para o
backend. A integração Privy, prova de revogação, recuperação do controlador e
tratamento de envios em voo ainda precisam ser concluídos nas tasks 2.x/5.x.
Enquanto isso, o signer local só funciona em Devnet e recusa mainnet. Não importar
uma seed de teste nem mudar somente RPC/variáveis para promover a operação.

Provas atuais em Accounts do ADMIN local: controlador verificado, mensagens
restritas e remoção confirmada. O agente usa `wallet:verify-signature -- --wallet ID
--expect allowed` após consentimento, ou `--expect denied` após remoção; comparação
de controlador usa `wallet:verify-controller -- --wallet ID --mode check` com NONE.
Não registrar novamente a referência para ocultar divergência. Não há comando de
produção para delegação financeira pronto: 2.3/2.4/2.5 e 5.x continuam requisitos.
O runbook não manda trocar manualmente owner, ampliar policy ou ligar mainnet.

Depois de cumprir os gates, registrar endereço/rede validados e os valores mínimos
autorizados pelo operador. Administrador financia USDC e SOL externamente. O sistema
deve verificar saldo, taxas e criação de ATA antes de gastar. Nunca usar Pix sandbox
como financiamento mainnet; ver `network-environments.md`.

## Acompanhamento e recuperação

- Monitorar idade de jobs, outbox pendente, leases recuperadas e estados de intervenção.
- Alertar sobre saldo SOL baixo, falta de USDC e observações inconclusivas/defasadas.
- Timeout de broadcast não prova falha. Consultar assinatura persistida; nunca
  apagar a tentativa ou emitir pagamento substituto para “destravar”.
- Emails pendentes retomam pela mesma outbox; falha de email não reverte aprovação.
- Suspensão bloqueia novos gastos e envios pelo backend; tentativas existentes
  continuam reconciliadas e podem liquidar se já tiverem sido enviadas.
- Revogação de signer não invalida bytes já assinados. Não anunciar cancelamento
  onchain de uma transferência em voo. A barreira Privy completa ainda é gate.

## Rollback

Suspender operações, interromper novas assinaturas/broadcasts e manter a execução
de reconciliação. Preservar despesas, assinaturas, reservas, versões e auditoria.
Não retornar a binário que ignore aprovação, nem fazer fallback ao signer local
depois de integrar Privy. Preferir correção progressiva das migrations; qualquer
restauração precisa considerar transações liquidadas depois do backup.

## Aceite antes de liberar empresas

Jonathan deve verificar DNS/remetente e emails reais, configuração Supabase,
origens/redirects, app Privy/plano/delegação, RPC com histórico, scheduler e
restauração. Depois, concluir roteiro com contas novas e valores mínimos aprovados.
Somente então decidir a liberação de empresas identificadas. Nenhuma dessas tarefas
é marcada como concluída apenas porque o código passou nos testes.

Plano Free Privy, validação Brevo e Supabase foram confirmados pelo titular em
05/11/2026; não repetir essas configurações. Entrega de convite/notificação de
negócio continua exigindo destinatário autorizado e confirmação de inbox (4.4).
Diagnósticos sem envio: `npm run auth:email:check` e `npm run security:check-data-api
-- --test-user`; este último usa apenas a conta local de teste já autorizada.

Testes de navegador já foram autorizados; registrar disponibilidade da ferramenta
e somente cenários efetivamente executados. Testes de código
usam PostgreSQL local, transports fake e renderização em memória, sem movimentar fundos.
