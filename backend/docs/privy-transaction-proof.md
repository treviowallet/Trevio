# Prova de assinatura de transação sem envio

Preparação da tarefa 2.4 em 03/11/2026. Ainda não é integração financeira liberada.

`src/gateways/privy-transaction-proof.ts` implementa o contrato existente
`ServerSigner` para `signTransactions`, usando o REST `signTransaction` da Privy.
Não possui método de envio e não é usado pelo resolver de Treasury nem pelo worker.
Produção/mainnet são recusadas. `signMessages` é recusado por esse adaptador.

O adaptador envia a transação serializada em base64 com autorização P-256, recebe
bytes assinados e verifica encoding canônico, limite de tamanho, mensagem byte a
byte, único signer esperado e assinatura Ed25519. A mensagem inteira cobre payer,
blockhash, contas e instruções: qualquer alteração é recusada. O piloto de prova
aceita versão 0, sem address lookup tables e com um único signer/fee payer.

Timeout/abort encerra a chamada aguardada e não inicia envio, retry oculto ou
operação em segundo plano. Nenhum erro bruto do provedor ou chave é retornado.
Não há nova dependência: reutiliza Kit, canonicalização e assinatura de autorização.

O gateway financeiro existente continua responsável por construir a transferência,
verificar rede/genesis/mint, saldos, taxas e ATA. Os testes conectam esse gateway ao
adaptador com uma Privy simulada que assina criptograficamente: cobrem transferência
de 0,000001 USDC com e sem criação de ATA e comprovam ausência de sendTransaction.
Também cobrem mensagem alterada mesmo com assinatura válida, assinatura corrompida,
base64 inválido, erro HTTP, timeout, abort e payer incorreto.

## Preparação e consentimento para a prova real

A policy de mensagens já consentida **não permite signTransaction** e não é
ampliada automaticamente. Accounts agora oferece consentimento separado de
assinatura sem envio. O proprietário remove primeiro o signer de mensagens e
confirma a nova permissão. O backend cria uma policy sob o mesmo controlador,
com janela de 10–15 minutos, TransferChecked de exatamente um atômico USDC Devnet
por instrução e ATA idempotente restrita por IDL/programId/mint/payer/programas.
Nenhum método de envio, exportação ou assinatura arbitrária é permitido.

A inspeção distingue SCOPED (mensagens) de SCOPED_TRANSACTION; expirado, o signer
pode continuar vinculado, mas a janela da policy impede assinatura. Remoção cobre
ambos os tipos sem tocar terceiros. A preparação de policy não concede autoridade;
o proprietário confirma addSigners pelo SDK. O agente não fez esse consentimento.

Após confirmação humana, o agente executa em backend:

```powershell
npm run wallet:verify-transaction -- --wallet tr3xjj3gh0bn7zwk7o3o2mw2
```

O comando usa referência local imutável, verifica vínculo/controlador/policy/prazo,
genesis e mint, constrói duas transações (transferência simples e com ATA), chama
somente signTransaction e verifica bytes/assinaturas Ed25519 pelo adaptador. Não
consulta saldo para fingir transferência nem imprime bytes assinados ou envia RPC
de broadcast. Retorna transferSignatureVerified/ataSignatureVerified, broadcast=false,
paymentsEnabled=false. Produção/mainnet e permissão apenas de mensagens são recusadas.

A recuperação de criação após resposta perdida já tem teste na prova de wallet.
2.3 foi concluída com as evidências do controlador. Falta demonstrar o método real
e aceitação das restrições ATA pelo provedor após consentimento antes de marcar 2.4.
A task 2.5 continua sendo o gate humano
para integrar a carteira financeira e aceitar custos; nenhum pagamento real foi liberado.

Fonte: [Privy signTransaction](https://docs.privy.io/api-reference/wallets/solana/sign-transaction).

Revisão documental em 05/11: as [regras Solana](https://docs.privy.io/controls/policies/example-policies/solana)
avaliam cada instrução; permissões genéricas por programId podem sobrepor limites
mais restritos. A prova precisa de regras exclusivas de signTransaction para SPL
TransferChecked com mint Devnet e limite explícito, além de criação idempotente de
ATA restrita. Não liberar todo System/Token/Associated Token Program para fazer o
teste passar. Para a ATA, validar a decodificação/restrições com o provedor antes de
consentimento; [IDLs](https://docs.privy.io/controls/policies/example-policies/solana-idls)
precisam ser pareados com programId. A aplicação valida genesis; assinatura Solana
isolada não codifica rede. Essa pesquisa não comprova aceitação da policy na API.
