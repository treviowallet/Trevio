# Admissão privada de empresas

Para os comandos mais usados, consulte [Comandos do operador](comandos-cli.md).

Novas empresas começam `PENDING`, exceto quando o operador já registrou uma
pré-aprovação vigente para o email confirmado do titular. Nesse caso, a empresa
nasce `APPROVED`. Membership ADMIN sozinho não é aprovação da plataforma.
Um email de contato confirmado identifica uma única empresa. Aprovar o email é
a própria decisão de aprovar essa empresa, antes ou depois do cadastro.

`POST /companies` exige identidade e email atual confirmado no Supabase. Salva o
email de contato obtido do provedor, cria membership/auditoria e enfileira a mensagem
de cadastro recebido em um commit. O corpo não aceita estado de aprovação.
Com pré-aprovação, o mesmo commit consome a autorização e registra a decisão e
uma notificação APPROVED, sem enviar uma notificação de espera contraditória.

## Consultar dados antes de decidir

Em `backend`, a CLI privada permite:

```powershell
npm run company:admission -- --list
npm run company:admission -- --list --status APPROVED
npm run company:admission -- --list --status REJECTED
```

A primeira consulta mostra até 100 empresas PENDING, com UUID, razão social,
nome, email confirmado de contato, timezone, data, vínculos ADMIN e última decisão
auditada. Os dados já estão persistidos: Company, Membership e auditoria são
criados juntos. Senha não fica nessas tabelas; autenticação pertence ao Supabase
Auth. A lista é uma consulta privada de operador, não uma rota pública.

## Aprovar uma vez pelo email

```powershell
npm run company:admission -- --action approve --email cliente@exemplo.com --operator Jonathan --reason "Cliente aceito no piloto"
npm run company:admission -- --list-approvals
```

O mesmo comando cobre os dois momentos: se a empresa já está PENDING, aprova esse
registro imediatamente; se ainda não existe, reserva o aceite para o cadastro.
Não há uma segunda aprovação por UUID. A lista mostra APPROVED quando vinculada
à empresa ou ACCEPTED_AWAITING_REGISTRATION enquanto aguarda o cadastro.

Cada email permite **uma única empresa**. O cliente continua criando seu login,
confirmando o email e preenchendo os dados da empresa. O backend compara o email
atual retornado pelo Supabase, nunca um campo enviado pelo navegador. Usa apenas
trim/lowercase, sem tratar aliases, pontos ou sufixos como a mesma identidade.
Com aceite anterior, o cadastro retorna APPROVED diretamente; a UI não passa pelo
estado de espera. Repetir o cadastro com a mesma identidade ADMIN ativa retorna a
empresa existente, sem duplicar dados ou notificações. Outra identidade não ganha
acesso à empresa somente por apresentar o mesmo email. O banco também impede
empresas duplicadas por email; contatos legados nulos são preservados.

Para retirar uma autorização ainda não usada:

```powershell
npm run company:admission -- --action revoke-preapproval --email cliente@exemplo.com --operator Jonathan --reason "Autorização retirada antes do cadastro"
```

Repetir a inclusão de uma autorização ativa não duplica nem altera seu motivo.
Autorizações usadas/revogadas preservam seu histórico; nova autorização é outro
registro explícito. Revogar a pré-aprovação não suspende empresas já aprovadas.
Aprovar novamente não duplica a decisão. Empresa REJECTED ou SUSPENDED não é
liberada por uma reserva: as transições operacionais continuam sendo verificadas.
Para suspender acesso existente, use suspend. Os nomes antigos `preapprove` e
`--list-preapprovals` continuam como aliases de compatibilidade, sem outra etapa.

Consumo, cadastro, membership, auditoria e outbox são atômicos. Um lock pelo email
serializa consumo/revogação/inclusão; rollback conserva a autorização disponível.
A tabela privada `trevio.company_preapprovals` tem RLS forçada. O runtime só pode
ler e preencher os campos de consumo; não pode inserir, revogar ou trocar emails.
Não há endpoint HTTP para gerenciar a lista.

`GET /onboarding/companies` exige somente Bearer e retorna as próprias empresas,
papel e estado de acesso, sem saldo ou dados financeiros. Permite mostrar espera,
recusa ou suspensão quando os endpoints operacionais retornam
`403 COMPANY_NOT_APPROVED`. Com múltiplas empresas o acesso operacional continua
exigindo `X-Company-Id` explícito. OpenAPI em `/docs/json` acompanha o contrato.

## Comando privado do operador

No diretório `backend`, configure `OPERATOR_DATABASE_URL` somente no ambiente
operacional privado, com credencial PostgreSQL apropriada e TLS. Não há endpoint
de aprovação nem segredo de operador no frontend. O comando não aceita JWT e não
usa `DATABASE_URL` como fallback. Essa credencial concede autoridade de plataforma;
não a disponibilize ao administrador de uma empresa.

```powershell
npm run company:admission -- --email cliente@exemplo.com --action approve --operator Jonathan --reason "Empresa aceita no piloto"
npm run company:admission -- --email cliente@exemplo.com --action reject --operator Jonathan --reason "Cadastro não aceito no piloto"
npm run company:admission -- --email cliente@exemplo.com --action suspend --operator Jonathan --reason "Operação suspensa"
npm run company:admission -- --email cliente@exemplo.com --action reactivate --operator Jonathan --reason "Revisão concluída"
```

Transições: PENDING→APPROVED (`approve`), PENDING→REJECTED (`reject`),
APPROVED→SUSPENDED (`suspend`), SUSPENDED→APPROVED (`reactivate`). Repetir a decisão
que já está vigente é no-op, sem outro evento/email. Transição inválida retorna
`INVALID_ADMISSION_TRANSITION`. Cada mudança incrementa `accessVersion`, registra
operador/motivo em auditoria e enfileira a notificação atomicamente.

O seletor `--company UUID_DA_EMPRESA` continua disponível como alternativa ao
email, especialmente para registros legados. Empresas antigas sem contato exigem
esse seletor; no primeiro comando de decisão, acrescente
`--contact-email email-verificado-pelo-operador@exemplo.com`. Sem contato não se
conclui uma nova decisão (`COMPANY_CONTACT_REQUIRED`). Verifique a titularidade
desse email antes de informá-lo. O comando não comprova entrega de mensagem.

## Concorrência e pagamentos existentes

Empresa é o primeiro lock das transações financeiras; mutações de negócio verificam
aprovação sob esse lock. A decisão usa lock exclusivo e invalida a versão anterior.
Worker verifica acesso antes de preparar/persistir e antes de broadcast, inclusive
retransmissão. Suspensão sem tentativa assinada cancela a despesa e libera a reserva.
Tentativa já assinada ou transmitida continua sendo reconciliada; resultado incerto
mantém reserva e finalidade comprovada pode liquidar mesmo após suspensão.

A barreira completa de delegação/revogação Privy e registro de envios em voo pertence
às tarefas 5.x ainda pendentes. Não anunciar que uma transferência já iniciada foi
cancelada, nem habilitar mainnet com base apenas nestes controles de admissão.

## Emails e recuperação

`COMPANY_NOTIFICATION` usa a outbox persistida com deduplicação por versão/evento,
lease, backoff e transporte SMTP. Funciona também para empresa bloqueada; suspensão
não pode impedir sua própria notificação. Payload inválido exige intervenção.
Falha SMTP não desfaz decisão; resposta SMTP perdida pode ocasionar email repetido,
mas não nova aprovação ou membership. Consulte sempre o estado atual no produto.

Convites e provisionamento de novas tesourarias são bloqueados para empresa sem
aprovação; sincronização e reconciliação financeira continuam necessárias.

Verificações: `npm test`, `npm run typecheck` e `npm run test:integration:local`
com PostgreSQL loopback descartável. Não execute migrations/reset de testes contra
Supabase. Os testes de migração criam e removem somente banco local `*_test` novo.
