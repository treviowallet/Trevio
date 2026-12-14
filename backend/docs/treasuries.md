# Treasuries e assinadores

## HTTP administrativo

Todas as rotas exigem Membership ACTIVE/ADMIN na empresa selecionada por
`X-Company-Id` (opcional quando há somente um vínculo ativo).

- `POST /treasuries`: `{ "name": "Operating Account" }`, com `Idempotency-Key`.
  Retorna 201 com `id`, `name`, `status`, `network`, `walletAddress`, `tokenMint`,
  `createdAt` e `updatedAt`. Estado inicial PROVISIONING. Wallet, envelope,
  outbox e auditoria são gravados no mesmo commit. Retries recuperam a resposta
  original, inclusive quando o provisionamento já progrediu; consulte o detalhe
  para obter o estado atual. Conteúdo divergente com a mesma chave retorna 409.
- `GET /treasuries`: `{ items, nextCursor }`; query `limit` (1–100, default 50)
  e `cursor` (UUID da última Treasury). Ordem crescente `(createdAt, id)`
  comparada com precisão do PostgreSQL. Cursor de outra empresa retorna 404.
- `GET /treasuries/:id`: estado atual do mesmo DTO público.
- `PATCH /treasuries/:id`: subconjunto não vazio de `name` e `status`.
  Estados solicitáveis: INACTIVE ou ACTIVE. Solicitar ACTIVE de uma Treasury
  não operacional retorna PROVISIONING e agenda nova verificação pelo outbox;
  apenas o resultado verificado de provisionamento publica ACTIVE.

Rede, mint, wallet e identidade não são editáveis. Não existe remoção física por
HTTP: budgets, atribuições e operações históricas continuam vinculados. INACTIVE
bloqueia novas autorizações e mantém o histórico para conciliação das existentes.
Nome aceita 1–100 caracteres, trim e normalização Unicode NFC.

## Material de assinatura

Cada wallet usa seed Ed25519 aleatória de 32 bytes, importada pelo `@solana/kit`.
O envelope versionado contém AES-256-GCM, nonce aleatório de 12 bytes, tag de
16 bytes e versão da chave. AAD inclui finalidade, companyId, treasuryId e
referência. Alterar qualquer campo/contexto impede a decriptação. A chave mestra
de 32 bytes em base64 vem de `TREASURY_KEY_ENCRYPTION_KEY`, somente server-side.

O resolver interno busca Treasury e envelope na mesma empresa, confere referência,
versão e wallet derivada. Importa a chave como CryptoKey não extraível; fornece
somente endereço público e métodos de assinatura ao gateway. Buffers de seed e
chave mestra são zerados em finally; nenhum plaintext é persistido ou logado.
DTOs, idempotência e auditorias administrativas usam uma lista explícita de campos
públicos e excluem envelopes e referências de assinatura.

`SANDBOX_FUNDING_SIGNER_REFERENCE` identifica uma origem distinta. Um adapter
interno `FundingSignerSource` carrega seu envelope do secret store operacional;
a finalidade AAD é exclusiva do financiador. Não busca chaves de Treasury como
fallback. Referência configurada sem adapter/material válido é indisponível;
uma referência sozinha não cria wallet ou fundos. O adapter operacional e os
gateways RPC reais serão integrados nas tarefas 10.2–10.6.

## Provisionamento e falta de SOL

A criação agenda `TREASURY_PROVISIONING` com payload apenas `{ treasuryId }`.
O handler interno consome uma lease já adquirida, verifica/resolve a mesma wallet,
chama o gateway fora de transações SQL e publica o resultado sob lock de Treasury
e lease vigente, usando relógio PostgreSQL. Perda da lease bloqueia atualização
de Treasury, outbox e auditoria pelo worker antigo.

O fee payer padrão é a própria Treasury. Deve possuir SOL suficiente para taxas
e eventual criação da ATA USDC. O financiador sandbox pode pagar provisionamento
somente por escolha operacional explícita, com assinador distinto e endereço
público auditado. O cliente não seleciona o fee payer nem fornece chaves.

Falta de SOL, ATA pendente, indisponibilidade RPC ou falha intermediária deixam
PROVISIONING_FAILED com outbox WAITING e backoff limitado (5–60 segundos).
Os erros persistidos são códigos fixos, sem mensagem/URL/bytes de SDK. Após financiar
a wallet correta e restaurar RPC, nova aquisição do mesmo outbox retoma o recurso;
não crie outra Treasury para recuperar a anterior. Reativação administrativa
invalida eventual lease antiga e reagenda verificação.

ACTIVE exige resposta verificada para a wallet/rede/mint, ATA operacional e SOL
suficiente do fee payer. Gateway ausente mantém pendência; não há fake habilitado
no bootstrap. O handler está testado com gateway fake e usa aquisição/rodada
limitada do [worker](workers.md); envio RPC real pertence à etapa 10.
Esta etapa não solicita airdrop, não transmite USDC e não fabrica saldo.

## Observações de saldo

O repository grava amountAtomic, slot bigint, observedAt, commitment finalized,
estado RECONCILED/UNRECONCILED e attemptVersion. Publicação bloqueia Treasury,
rejeita slot atrasado, valor conflitante no mesmo slot, timestamp futuro ou versão
das tentativas alterada. Tentativas PREPARED/SUBMITTED conhecidas tornam a
observação UNRECONCILED até existir conciliação conclusiva; delta de saldo não é prova.

Leitura para decisão usa sempre a observação mais recente: exige Treasury ACTIVE,
snapshot RECONCILED, versão compatível e idade dentro de BALANCE_MAX_AGE_MS.
Não recupera snapshot antigo utilizável se o mais recente é inconclusivo. A
observação sozinha não representa crédito disponível: despesas/reservas/alocações
ainda devem ser contabilizadas no mesmo protocolo de locks. Valores JSON são
strings; ausência de observação é null/UNOBSERVED, sem saldo fictício zero.
