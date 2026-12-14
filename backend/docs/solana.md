# Solana Devnet — validação e provisionamento

Referência: tasks 10.1–10.5 e 12.1 em
[tasks.md](../../openspec/changes/archive/2026-11-01-build-trevio-backend-mvp/tasks.md).

## Estado implementado

Dependências compatíveis: `@solana/kit@8.4.0`, `@solana-program/token@0.17.0` e
`@solana-program/system@0.15.0`. ESM mantido, sem `@solana/web3.js` v1.

O contexto RPC verifica o genesis completo da Devnet. O mint permitido é o USDC
Devnet Circle: programa SPL Token clássico, 82 bytes, inicializado e seis decimais.
ATA é derivada de wallet/mint/programa; contas existentes devem ter 165 bytes,
owner/mint/programa esperados e estado Initialized. Frozen, dados inválidos e
valor fora do BIGINT são recusados. Leituras são finalized com slot mínimo,
valores bigint e ausência de ATA explícita. O SDK omite finalized no transporte
porque esse é o default do servidor RPC; o gateway o seleciona explicitamente.

Fee payer precisa ser wallet do programa System com SOL para getFeeForMessage
mais o rent de cada ATA ausente, consultado por getMinimumBalanceForRentExemption.
`SOLANA_RPC_TIMEOUT_MS` (default 5000) limita a operação completa. O deadline do
worker também cancela os RPCs aguardados; erros não expõem URL, API key ou chaves.

## Gateway de provisionamento — task 10.3 concluída

O bootstrap usa `createSolanaProvisioningGateway`. A rodada do worker retoma o
mesmo Treasury/outbox. O gateway valida rede/mint, lê ATA/SOL, constrói
CreateAssociatedTokenIdempotent, estima taxa/rent e só então assina/envia.
Falta de SOL impede assinatura/envio. O fee payer padrão é o Treasury; usar o
financiador exigirá fonte de assinador configurada nas tarefas posteriores.

sendTransaction não publica ACTIVE: é preciso reler a ATA inicializada em
finalized. Enquanto ela não aparece, retorna ATA_PENDING. Retry preserva wallet,
ATA e envelope. O helper interno provisionRecipient cria ATA somente com a chave
do fee payer. A preparação de pagamento de 10.4 incluirá a instrução de ATA nos
bytes preparados, sem chamar esse helper de envio. Nenhum helper é rota HTTP.

READY permite publicar ACTIVE sob lease. Falhas mantêm PROVISIONING_FAILED,
outbox WAITING e backoff; lease perdida não publica sucesso. Provisionamento não
insere observação de saldo. Pagamento e saldo utilizável dependem de 10.4–10.5 e 12.1.

## Evidência de 2026-10-08

RPC: genesis Devnet esperado, mint válido, slot finalized `508913195`. ATAs dos
dois Treasuries ausentes; USDC observado zero nos slots `508913199` e `508913203`.
Verificação do fee payer: INSUFFICIENT_SOL para ambos.

Com o novo bootstrap no container, GET /health respondeu 200. Duas rodadas
autenticadas do worker retornaram 200 com um outbox pendente cada, errors=0.
Os dois Treasuries ficaram PROVISIONING_FAILED com outbox WAITING,
lastError=INSUFFICIENT_SOL e attempts=2. Não houve envio ou observação de saldo
fabricada (zero linhas de TreasuryBalanceObservation nessa empresa).

| Treasury                                           | Wallet pública Devnet                          |
| -------------------------------------------------- | ---------------------------------------------- |
| Operating (`f6b7b597-e564-4e54-acd3-52c1b5c36f5c`) | `3MPZMXcHbpD7RA9QH94qmx9cGUREbZEVjS4njGkhJEfA` |
| Reserve (`986542db-d1be-4d5b-b3d5-986302f826ca`)   | `4DVmpbn398Tc91ntDkrQWJitfsbRvSagunQ4NqzSfttV` |

Tentativa de requestAirdrop de 0,1 SOL para Operating não obteve resposta de
sucesso: SOLANA_RPC_UNAVAILABLE. Não há assinatura ou crédito confirmado.
Abasteça as wallets com SOL **Devnet**, por exemplo pelo
[faucet oficial](https://faucet.solana.com/), e retome o worker autenticado.
Uma quantia de teste como 0,01 SOL por wallet permite tentar criar uma ATA;
o gateway confere o custo atual antes de assinar. USDC para gastos será preparado
na etapa seguinte.

Após dois airdrops feitos pelo usuário, cada wallet recebeu 500000000 lamports
(0,5 SOL). O worker retomou os mesmos outboxes e wallets, criou as ATAs e retornou
ATA_PENDING até a leitura finalized. Na rodada seguinte, ambos ficaram ACTIVE e
os outboxes DONE, lastError null, attempts=4. Nenhuma observação de saldo foi
fabricada. Cada criação consumiu 1493440 lamports (0,00149344 SOL); restaram
498506560 lamports (0,49850656 SOL) em cada wallet. USDC permanece zero.

Operating: ATA `9GcPtWZseRoFHSHr5rXTSfHNTasYy4gC8Hqfj8mCdmqX`, criação no slot
`508923450`, assinatura
`4myB8oa2vWXbWaLk7EpCnTsKJbifJqEYT1Ley5ZbsZ8tSQFmTiWtibmt8CVXRK59W5i6qrfQbbFx56RMwnzJVXRH`.
Reserve: ATA `5STjBaBpU8gUs8B262idq3o3JUJxDT4bsMw75HQdxCxU`, slot `508923459`,
assinatura
`4Cp733fyp2SzYjEcb37rkHsUGqH2pMGF42iaMqxZpuqNxecgkU4hyxtFPSg6BoVHkCiNpkW7CRUfu1oLT8cDot2J`.
As duas assinaturas foram consultadas com histórico finalized, err null. Leituras
posteriores das ATAs nos slots `508923699` e `508923705` confirmaram sua existência.

Testes SDK/RPC fake verificam instrução, assinatura, falta de SOL, ATA pendente e
retry sem nova wallet. PostgreSQL local verifica persistência/lease e ausência
de saldo fabricado; não representam liquidação Devnet.

## Relógios e agendamento

O relógio do Docker ficou aproximadamente 350 ms atrás do host durante a suite.
Jobs novos não eram imediatamente elegíveis. PaymentJob e outbox de convite/
provisionamento (incluindo reativação) agora usam clock_timestamp do PostgreSQL
explicitamente em nextRunAt. Períodos/avaliação/expiração mantêm o relógio de
negócio. O teste com API dez segundos à frente e a suite de integração completa
passaram: 76/76, incluindo SDK com RPC simulado.

Fontes: [genesis oficial](https://github.com/solana-labs/solana/blob/master/sdk/src/genesis_config.rs),
[mints Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses) e
[métodos RPC](https://solana.com/docs/rpc/http).

## Preparação e reconciliação — tasks 10.4 e 10.5

`createSolanaPaymentGateway` lê o USDC em bigint com slot/horário finalized.
prepareTransfer verifica origem/assinador, rede/mint, saldo e SOL antes de assinar
TransferChecked com seis decimais. Uma ATA ausente do recipient é criada pela
primeira instrução dos mesmos bytes; nenhuma transmissão ocorre na preparação.
O gateway retorna assinatura, bytes base64, blockhash, lastValidBlockHeight,
ATAs e índice da instrução financeira. Falta de USDC/SOL impede assinatura.

broadcast verifica os bytes persistidos, assinatura Ed25519 e correspondência
com origem, destino, valor, ATAs e blockhash. Retries enviam exatamente os mesmos
bytes; não carregam assinador nem geram nova tentativa. Resposta perdida é
reconciliada pela assinatura persistida.

getTransferStatus sempre pesquisa histórico. Sucesso/erro exigem finalized;
confirmed/processed são PENDING. Sucesso inclui slot e horário do bloco. RPC
indisponível, cancelamento ou dados inconclusivos produzem UNKNOWN. Blockhash
vencido sozinho não prova falha: a ausência só permite EXPIRED quando altura
finalized ultrapassa a validade, isBlockhashValid é falso, o nó declara histórico
local desde genesis (firstAvailableBlock e minimumLedgerSlot zero), getTransaction
é null e uma segunda consulta histórica confirma ausência. RPC público podado
pode exigir intervenção, preservando reservas e a assinatura original.

Sete testes de contrato SDK/RPC simulado e um teste PostgreSQL com SDK real
verificaram preparação sem envio, precisão, assinatura, criação de recipient,
retransmissão dos bytes já commitados após reinício, finalized, erro e expiração
conservadora. Suite PostgreSQL: 77/77; unit/HTTP: 57/57. Isso não representa uma
transferência de USDC Devnet; as duas wallets ainda têm USDC zero. A publicação
utilizável do saldo foi concluída na task 12.1, descrita abaixo. Financiador,
scanner e roteiro de fundos estão em [solana-funding-smoke.md](solana-funding-smoke.md).

## Sincronização — task 12.1

Cada rodada descobre jobs TREASURY_SYNC de Treasuries ACTIVE/INACTIVE com chave
única, sem substituir leases ou backoff existentes. O handler consulta tentativas
conhecidas fora de locks e reconcilia provas finalized de expense/topup. Expenses
convertem a reserva uma vez; topups preservam paidAt. UNKNOWN/PENDING/EXPIRED não
liberam reservas nem autorizam uma segunda transferência pelo sincronizador.

A leitura de saldo exige slot pelo menos igual ao maior slot finalized conhecido.
A publicação bloqueia Treasury e confere attemptVersion capturada antes dos RPCs,
slot monotônico e lease atual. Tentativa nova, slot atrasado ou lease substituída
não publicam crédito. Tentativas ainda não resolvidas deixam UNRECONCILED. Somente
o valor observado é publicado; nunca somar quote ou depósito estimado ao saldo.
O mesmo job fica WAITING para a próxima leitura em metade de BALANCE_MAX_AGE_MS,
com nextRunAt pelo relógio do banco. Não há timers ou RPC após a resposta HTTP.

Seis cenários PostgreSQL verificam descoberta/recorrência, UNKNOWN/reserva,
finalização, nova tentativa durante RPC, slot atrasado, lease perdida e topup.
Em Devnet real, após reiniciar o container para carregar o bootstrap, duas
rodadas retornaram 200/completed=1/errors=0 cada. Operating publicou USDC zero,
RECONCILED/version=0 no slot `508926939` às `2026-10-08T19:46:48.535Z`; Reserve,
no slot `508926943` às `2026-10-08T19:46:49.441Z`. Não houve transferência USDC.

Contratos oficiais: [histórico de assinaturas](https://solana.com/docs/rpc/http/getsignaturestatuses),
[validade do blockhash](https://solana.com/docs/rpc/http/isblockhashvalid) e
[envio de transação](https://solana.com/docs/rpc/http/sendtransaction).
