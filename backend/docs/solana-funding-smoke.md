# Financiador, depósitos e smoke Devnet

Referência: tasks 10.6, 12.2 e 10.7 de
[tasks.md](../../openspec/changes/archive/2026-11-01-build-trevio-backend-mvp/tasks.md).

## Financiador — task 10.6

O SandboxFundingGateway exige origem e assinador da referência configurada,
distintos do destinatário. A chave do Treasury receptor nunca assina o topup.
Prepare usa TransferChecked/ATA/fee payer pela autoridade do financiador; envio e
consulta reutilizam a tentativa persistida. As rotas Pix da etapa 11 são futuras.

Em desenvolvimento, configure SANDBOX_FUNDING_SIGNER_FILE com
`.secrets/sandbox-funding.json` e execute `npm run funding:create`. O script gera
uma wallet própria, guarda envelope AES-256-GCM/AAD de finalidade funding em
arquivo ignorado pelo Git, valida decriptação e imprime somente endereço público.
Reexecução preserva a carteira; arquivo inválido não é sobrescrito. O bootstrap
usa esse adapter separado da tabela TreasurySigner. Produção precisa de um
secret store/arquivo montado apenas no servidor; não versionar nem servir `.secrets`.
O master key continua server-side em TREASURY_KEY_ENCRYPTION_KEY. Carteiras
Treasury guardam envelope em `trevio.treasury_signers`; não possuem senha de login.

Wallet do financiador preparada: `98yTWSh9zm1JzKCNTyA515bYwuWyJ8d2dLxt5hCY4a4t`.
Bootstrap de taxas: 0,005 SOL Devnet transferidos de Operating ao financiador,
com journal persistido antes do envio. Assinatura
`46m2LS25E6L7HNwDec1TbJaqT9jQ1dpxqiUa1C6NmrbJKeCr2KgoKim4BP7cTawk9NDn4ZtwgsitNNjpUZYF32DX`,
finalized/err null no slot `508931852`. Taxa efetiva: 5000 lamports (0,000005 SOL).
Saldo do financiador: 5000000 lamports; Operating: 493501560 lamports. O valor
transferido continua em wallet do projeto; USDC não mudou. Não é preciso outro
airdrop SOL para tentar o smoke.
Três testes de contrato verificam assinatura somente pelo financiador, referência
errada, AAD de Treasury recusada, arquivo ausente/corrompido e criação idempotente.

## Scanner de depósitos — task 12.2

O worker lê até cinco assinaturas finalized da ATA por rodada e analisa
getTransaction jsonParsed com meta.err null, slot, horário, mint/decimais e owners
nos token balances. Transfer/TransferChecked e MintTo/MintToChecked de USDC são
entradas observadas; em mint, a origem identifica a autoridade do mint e não há
source token account. Conta própria para si mesma não é depósito por transferência.
Dados ausentes/podados, SPL não analisável ou ownership incompatível suspendem a
página sem avançar checkpoint.

Índice canônico: todas as instruções top-level primeiro, seguidas das internas
ordenadas por parent index. O filtro de Treasury não renumera esses índices.
Cada depósito tem identidade network/signature/instructionIndex/treasuryId; retry
recupera a linha original e conflito de conteúdo não sobrescreve histórico.
Somente a instrução exata de um SANDBOX_TOPUP conhecido é excluída; outras entradas
da mesma assinatura continuam individuais.

depositCheckpoint é JSON versionado com watermark, head e before. Um backlog
é paginado antes de promover a nova watermark, preservando entradas antigas e
novas que chegaram durante a varredura. Checkpoint/deposits/snapshot e lease são
publicados no mesmo commit sob lock do Treasury; perda de checkpoint/lease faz
rollback. O scanner não aumenta o saldo somando depósitos; o valor é sempre RPC.

Quatro testes SDK/RPC fake e testes PostgreSQL verificam múltiplas instruções,
múltiplos Treasuries, índices internos, replay, paginação, metadata inconclusiva,
exclusão exata do topup e rollback. Em Devnet real, duas rodadas retornaram
200/completed=1/errors=0 e registraram como watermark as assinaturas de criação
das ATAs. Nenhum depósito USDC havia chegado naquele momento.

## Smoke Devnet — task 10.7 concluída em 2026-10-09

Pré-verificação, sem assinatura/envio:

```powershell
npm run smoke:devnet -- --treasury f6b7b597-e564-4e54-acd3-52c1b5c36f5c
```

A origem é o financiador configurado; destino deve ser Treasury ACTIVE da
Devnet. Valor padrão: 0,000001 USDC; máximo por smoke: 0,01 USDC. Execução real:

```powershell
npm run smoke:devnet -- --treasury f6b7b597-e564-4e54-acd3-52c1b5c36f5c --submit
```

Antes do envio, bytes/assinatura/validade são gravados com criação exclusiva e
flush em journal ignorado `.secrets`. Repita o mesmo comando para consultar/
retransmitir a mesma assinatura. Não remova um journal pendente. FINALIZED exige
prova e leitura de saldo com slot mínimo correspondente. UNKNOWN/FAILED/EXPIRED
não geram outra transferência automaticamente; `--case` distingue um novo caso
operacional explícito. Esse smoke não fabrica quote/Pix/expense no banco: sua
entrada será observada como depósito externo pelo scanner.

Pré-verificação real executada: BLOCKED/INSUFFICIENT_USDC, origem com zero USDC,
sem assinatura/envio. O roteiro financeiro completo e a assinatura de USDC
finalized permanecem pendentes. O teste do CLI em PostgreSQL descartável/RPC fake
verificou bloqueio mesmo com --submit, sem journal, envio ou efeito financeiro.
Falta de USDC retorna exit code 2, para não aparentar sucesso em automação.

Para obter USDC de teste, use o [faucet público da Circle](https://faucet.circle.com/?chain=SOL):
asset USDC, network Solana Devnet, Send to = wallet do financiador acima.
O site oferece Send 20 USDC, sem conta obrigatória. O smoke usará somente o valor
mínimo configurado; o restante permanece na origem. SOL e USDC são saldos separados.

## Validação desta retomada

Tasks concluídas: 10.3–10.6 e 12.1–12.2; OpenSpec 85/113. Passaram 64 testes
unit/HTTP e 86 de integração PostgreSQL. O caso do CLI foi reexecutado após o
ajuste de exit code 2 e continuou aprovado. Format/lint/typecheck, build,
smoke do servidor dev/compilado, diff check e OpenSpec validate passaram.
Provisionamento/leituras/scanner e bootstrap SOL têm as evidências Devnet
registradas acima e em solana.md. Testes de pagamento USDC ainda usam RPC fake;
10.7 permanece aberta. Nenhum teste de navegador foi executado. Não arquivar a
mudança enquanto os contratos financeiros e os gates finais estiverem pendentes.

## Retomada de 2026-10-09

Os containers da API e do PostgreSQL de testes estavam parados. A API foi
recriada/iniciada com `docker compose up -d api`; o PostgreSQL descartável
`trevio-postgres-test` permaneceu parado. O `.env` da API não foi alterado.

Uma query runtime dentro da API confirmou o destino Supabase, TLS verificado,
role `trevio_runtime` e schema privado `trevio`. Os dois Treasuries acima
continuam ACTIVE. `/health` e `/docs/json` responderam 200, com 35 operações
OpenAPI no ambiente de desenvolvimento. Essa verificação não aplicou
migrations, seed ou fixtures ao Supabase.

A pré-verificação de `smoke:devnet` para Operating voltou a retornar
BLOCKED/INSUFFICIENT_USDC: o financiador configurado possui `0.000000` USDC.
O comando foi executado sem `--submit`, sem preparar ou enviar transferência.
A task 10.7 permanece aberta e o progresso continua 85/113.

Para desbloquear, no faucet público da Circle selecione USDC e Solana Devnet,
informe a wallet do financiador
`98yTWSh9zm1JzKCNTyA515bYwuWyJ8d2dLxt5hCY4a4t` e solicite os tokens de teste.
Depois, reexecute a pré-verificação antes do envio. SOL sozinho não substitui
USDC; a transferência finalized e a leitura real do saldo ainda são necessárias
para concluir a tarefa e liberar a sequência financeira da etapa 11.

## Transferências reais confirmadas em 2026-10-09

O usuário abasteceu o financiador com 20 USDC Devnet. Antes do broadcast,
passaram novamente 64 testes unit/HTTP e 86 de integração no PostgreSQL
descartável, incluindo isolamento, concorrência, leases e recuperação.
Os journals foram persistidos antes do envio; reexecução consultou as mesmas
assinaturas. Foram enviados 0,000001 USDC a cada Treasury, ambos finalized:

- Operating: assinatura
  `2Ag46nYusK4jRUhs71D8cuQhZoR2hAp7pf7cyYVpGU4ci88Re1Ynrdb3B7FdveEqPCTzcVLb9nuKibkqDz6EQ1rY`,
  slot `509199892`, saldo real `0.000001` USDC.
- Reserve: assinatura
  `5YZudNSYgVh5buj9iXYy11ofvLrMMT3KEEmnwqSM4oC8FfWgCpTigrigwc7pPHjutooZfqPbkLq1JctZgErRA7Nb`,
  slot `509199977`, saldo real `0.000001` USDC.

Duas rodadas HTTP do worker retornaram 200/completed=1/errors=0. O scanner
persistiu dois depósitos individuais FINALIZED com instructionIndex=0, um por
Treasury, e publicou observações RECONCILED nos slots `509200079` e `509200088`,
respectivamente. Não houve crédito fictício, quote, Pix ou expense de teste
inseridos no Supabase. A task 10.7 passou a concluída; as etapas Pix e relatórios
continuam com seus próprios contratos e gates.

Backup privado: `scripts/backup-development.mjs` reúne configuração efetiva,
credenciais de conexão, identidades/IDs, envelopes dos assinadores, journals,
assinaturas e documentação em `.secrets/development-backup-<instante>.json`.
Execute dentro da API de desenvolvimento para usar a configuração runtime.
O diretório é ignorado pelo Git e pelo build Docker. O backup não contém senhas
de usuários Auth indisponíveis nem substitui backup completo do PostgreSQL.
