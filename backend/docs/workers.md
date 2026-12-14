# Worker persistente de pagamentos

`POST /internal/workers/payments/run` aceita corpo vazio ou `{}` e exige
`Authorization: Bearer <WORKER_SECRET>`. Não aceita valores, destinatários ou IDs
financeiros do cliente. Secret aleatório de pelo menos 32 caracteres é comparado
por digest de tamanho fixo e `timingSafeEqual`. Secret ausente/inválido ou JWT de
usuário (incluindo ADMIN) retorna 401, sem adquirir trabalho ou consultar Auth.
Configuração runtime sem secret também impede bootstrap.

O bootstrap conecta os gateways Solana Devnet de provisionamento, pagamentos,
saldo e depósitos. A rodada descobre outboxes TREASURY_SYNC e publica snapshots
finalized com versão/slot/lease conferidos, reagendando a mesma outbox para leituras
recorrentes. Depósitos e checkpoint são persistidos junto da observação; saldo
nunca é calculado somando entradas do scanner. Veja [solana.md](solana.md) e
[solana-funding-smoke.md](solana-funding-smoke.md). Pix sandbox está conectado ao
mesmo worker; veja [topups.md](topups.md).

## Rodada e posse

Defaults: no máximo cinco jobs, orçamento de 20 segundos e lease de 60 segundos.
Um job é adquirido por vez com CTE/`FOR UPDATE SKIP LOCKED`, UUID novo de lease e
`leaseUntil` pelo relógio PostgreSQL. Novos jobs/outboxes e reativação de Treasury
também consultam esse relógio para nextRunAt; diferença com o relógio da API não
atrasa a elegibilidade inicial. Jobs READY/WAITING vencidos ou RUNNING com
lease expirada são elegíveis. Tentativas PREPARED/SUBMITTED têm prioridade sobre
pagamentos ainda não assinados. Cron sobreposto é esperado e não prepara duas
tentativas para a mesma operação.

Cada efeito financeiro usa locks Treasury→Employee→Budget. Progresso exige token
da lease, RUNNING e prazo ainda válido, com guard no commit. Worker antigo não
publica progresso/finalização nem descarta bytes do novo proprietário. Lease
expirada permite retomar trabalho, sem constituir prova de falha onchain.

RPC tem AbortSignal e deadline menor que tempo restante, reservando margem para
persistência; gateway deve cancelar a conexão e encerrar antes de resolver.
A operação é sempre aguardada, sem `Promise.race` que abandone envio, timers
residentes ou dependência de execução após resposta. Quando não cabe outro passo,
persiste WAITING/`nextRunAt` e responde. Backoff cresce de 5 até 60 segundos.

A rodada permite no máximo um outbox com fatia máxima de 20% do tempo (até quatro
segundos), após slots financeiros prioritários. SMTP e provisionamento já usam
handlers recuperáveis. TREASURY_SYNC usa o reconciliador finalized e scanner de
depósitos reais no bootstrap. Ausência de adapter/configuração conserva WAITING,
sem assinatura ou ativação simulada.

## Assinatura e retomada

Antes de assinar, reavalia regras atuais excluindo apenas a própria reserva dentro
da transação bloqueada. Insere nova ExpenseEvaluation imutável e substitui períodos
e reserva atomicamente; recusa cancela expense/libera reserva/finaliza job.
Regras, epoch, budget, categoria e Treasury são conferidos novamente após preparar
fora da transação. Alteração durante preparação descarta bytes sem envio e
agenda reavaliação. Expense mantém origem, destinatário, valor e categoria originais.

Preparação não transmite. PREPARED guarda assinatura, bytes base64, wallets/contas
SPL, mint/rede, valor, blockhash, validade e índice da instrução antes de qualquer
broadcast. Persistência incrementa `Treasury.attemptVersion`, impedindo uso de
observação que não conciliou a nova tentativa. Unicidade ativa por proprietário e
identidade de pagamento `(network,signature)` são protegidas por índices SQL.

Após commit, consulta assinatura persistida; retransmissão usa os mesmos bytes.
Queda depois do envio e antes de SUBMITTED é retomada como PREPARED potencialmente
transmitida. Alterações administrativas posteriores à assinatura não interrompem
conciliação. Somente finalized sem erro confirma despesa e converte reserva uma
vez. Falha onchain definitiva libera crédito uma vez. UNKNOWN, timeout ou máximo
de retries nunca libera reserva.

Expiração exige busca histórica, assinatura comprovadamente ausente e altura
finalized superior à validade. Cache recente vazio não basta. Prova conclusiva
marca tentativa EXPIRED, preserva reserva e agenda o mesmo job; após reconciliar
observação pode preparar outra tentativa, mantendo todas as assinaturas antigas.
Histórico com sucesso finalized prevalece sobre blockhash vencido. UNKNOWN após
12 rodadas operacionais sinaliza INTERVENTION, preservando reserva e assinatura.

## Operação e recuperação

Resposta/log de rodada registra quantidade total e por tipo, concluídos,
pendentes, fences, leases recuperadas, maior idade pendente e erros sanitizados.
`lastError` guarda somente códigos fixos: AWAITING_FINALIZED,
PAYMENT_RECONCILIATION_UNKNOWN, BALANCE_RECONCILIATION_REQUIRED,
AUTHORIZATION_CHANGED, WORKER_DEADLINE, PAYMENT_OPERATION_PENDING, entre outros.
Secrets, envelopes, tokens de convite, bytes e mensagens de SDK não entram no log.

1. Verifique idade, status, lastError, lease e todas as assinaturas do job.
2. Restaure RPC, financiamento SOL/USDC ou signer antes de retomar.
3. Consulte histórico finalized das assinaturas existentes; ausência inconclusiva
   mantém a reserva. Nunca apague tentativa, reserva ou despesa para "destravar".
4. Para INTERVENTION, um operador autorizado pode reagendar o mesmo job como
   WAITING com nextRunAt atual e lease vazia, somente após revisar a causa. A
   rodada consulta a mesma tentativa; não cria novo pagamento por esse comando.
5. Nova assinatura exige prova conclusiva da expiração anterior e autorização
   reavaliada. Se houve sucesso, finalize a operação original uma vez.

Não existe endpoint público de liberação manual ou confirmação fictícia.
Topup financiado usa o mesmo protocolo, com signer
de origem separado e paidAt preservado. Os testes locais usam gateways fake e
PostgreSQL real; uma assinatura fabricada de teste não comprova envio devnet.
