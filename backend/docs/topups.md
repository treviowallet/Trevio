# Pix sandbox e topups Devnet

O financiamento é SANDBOX: nenhum payload autoriza pagar Pix real. A entrega
financeira usa USDC Solana Devnet do financiador configurado ao Treasury.

## Cotação

`POST /topup-quotes` exige Bearer Supabase, Membership ADMIN e seleção de empresa
por `X-Company-Id` quando houver múltiplos vínculos. Corpo estrito:

```json
{ "treasuryId": "11111111-1111-4111-8111-111111111111", "fiatAmount": "5000.00" }
```

Use o ID real de Treasury ACTIVE da empresa. Não aceita wallet externa, taxas,
câmbio ou prazo do cliente. A resposta 201 contém `mode: SANDBOX`,
`fiatCurrency: BRL`, dinheiro em strings, taxas, `exchangeRate`, `usdcAmount`,
`expiresAt` e ID da cotação. Defaults server-side: câmbio 5,08 BRL/USDC,
taxa de rede 9,90 BRL, serviço 20,00 BRL e validade de 300 segundos.
5000,00 BRL resulta em 978,366141 USDC, arredondando para baixo em seis casas.

Precisão inválida/campos extras retornam 400; ausência de identidade 401;
EMPLOYEE 403; Treasury de outra empresa ou ausente 404; destino inativo ou
não operacional 409; valor líquido não positivo ou fora do intervalo 422
`INVALID_QUOTE_AMOUNT`. Configuração financeira indisponível retorna 503.
A cotação não cria PaymentJob, não confirma Pix e não altera saldo onchain.

## Pedido

`POST /topup-orders` recebe somente `{ "quoteId": "UUID_DA_COTACAO" }`, exige
ADMIN e `Idempotency-Key`. Retorna 201 com pedido AWAITING_PAYMENT, cotação,
referência SANDBOX, `pixPayload` iniciado por `SANDBOX_ONLY|NOT_A_REAL_PIX|` e
prazo de pagamento (default 900 segundos). Esse texto não é um Pix pagável.
Uma cotação gera um pedido: mesma chave/conteúdo recupera o original, inclusive
após expiração; outra chave para a mesma cotação retorna 409
`QUOTE_ALREADY_ORDERED`. Cotação vencida retorna 409 `QUOTE_EXPIRED`.
Criar ou atualizar o pedido não confirma pagamento nem cria trabalho de entrega.

## Confirmação e acompanhamento

`POST /sandbox/topup-orders/:id/events` existe somente com `PIX_MODE=sandbox`,
exige ADMIN e recebe:

```json
{ "eventId": "evento-novo-001", "type": "PAYMENT_CONFIRMED", "fiatAmount": "5000.00" }
```

O servidor resolve origem/referência/empresa e assina um envelope HMAC com
`PIX_SANDBOX_EVENT_SECRET`, que não é enviado ao cliente. Evento, `paidAt`,
histórico e PaymentJob são atômicos. Replay idêntico recupera o resultado;
mesmo eventId com conteúdo diferente retorna 409. Valor incompatível ou evento
recebido após o prazo é persistido como REQUIRES_RECONCILIATION, sem entrega.

`GET /topup-orders/:id` exige ADMIN e retorna cotação/pedido, `pendingReason` e
assinaturas/status das tentativas, sem bytes ou material de assinatura. Consultar
ou atualizar essa resposta não confirma Pix; "I've paid" não é confirmação.
Estados: AWAITING_PAYMENT → PAYMENT_CONFIRMED → DELIVERING → COMPLETED.
COMPLETED exige transferência finalized sem erro. Falta de SOL/USDC antes de
assinar preserva PAYMENT_CONFIRMED e o pagamento simulado, com job WAITING.
Timeout/UNKNOWN mantém a tentativa para reconciliação. Não somar entrega
estimada ao saldo: a observação RPC conciliada define o dinheiro disponível.

Falha onchain definitiva mantém DELIVERY_FAILED, `paidAt`, Pix e histórico,
com job INTERVENTION. Recuperação administrativa de desenvolvimento:

```powershell
$env:TOPUP_RECOVERY_ACCESS_TOKEN = "ACCESS_TOKEN_ATUAL_DO_ADMIN"
npm run topup:resume -- --company UUID_DA_EMPRESA --order UUID_DO_PEDIDO
```

O token fica somente no processo. O comando exige Membership ADMIN atual e
consulta a assinatura antes de retomar o mesmo job/pedido. UNKNOWN bloqueia a
retomada; PENDING reaproveita a tentativa; finalized conclui sem novo envio;
falha/expiração conclusivas preservam a tentativa antiga e permitem outra no
mesmo pedido. Lease vigente de outro worker impede interferência. Nenhum novo
Pix é criado. Em produção, use o mesmo procedimento por operação autenticada
controlada, sem expor um endpoint de reset de estados.

## Roteiro Devnet

Faça login no Swagger e use o access_token do ADMIN em Authorize. Confirme o
financiador USDC/SOL por `smoke:devnet` sem `--submit`; utilize Treasury ACTIVE.
Para testar entrega pequena com os defaults, cote `fiatAmount: "30.00"`:
líquido 0,10 BRL, entrega de `0.019685` USDC. Crie pedido com chave nova,
simule evento com valor 30,00 BRL, execute rodadas HTTP autenticadas do worker
com WORKER_SECRET e consulte o pedido até COMPLETED. Confira assinatura,
finalidade e observação reconciliada; a instrução SANDBOX_TOPUP não deve aparecer
novamente como depósito externo. Não aplicar seed/fixtures ao Supabase.

O fluxo HTTP completo foi verificado com gateway fake/PostgreSQL local,
incluindo poll sem confirmação, replay, persistência anterior ao broadcast e
conclusão única. O smoke real da task 10.7 prova transferências Devnet separadas;
ele não substitui a evidência de pedido Pix real da task 14.6.
