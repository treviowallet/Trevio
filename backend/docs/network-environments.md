# Redes financeiras e limites desta entrega

`SOLANA_NETWORK` aceita `devnet` ou `mainnet`. `USDC_MINT` deve corresponder
exatamente ao mint nativo da rede; não aceita token arbitrário ou USDC bridged.

- Devnet: `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
- Mainnet: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.

Referência: [endereços USDC da Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses).
Cada RPC é verificado pelo genesis completo, seguido da verificação do programa,
inicialização e seis casas decimais do mint. Genesis segue a
[configuração do protocolo Solana](https://github.com/solana-labs/solana/blob/master/sdk/src/genesis_config.rs).
Não se identifica rede pelo hostname do provedor.

## Separação e histórico

Use ambientes e bancos separados. As rotinas de autorização e sincronização
recusam Treasury incompatível com rede/mint configurados. Tentativas e depósitos
mantêm rede/ativo originais; nenhuma migration promove histórico Devnet para mainnet.
DTOs conseguem representar ambos sem reinterpretar os registros históricos.

Mainnet exige `PIX_MODE=disabled`. Nesse modo as rotas de cotação, pedidos e eventos
Pix sandbox não são registradas. Services e signer sandbox também recusam novas
ações mesmo se invocados diretamente. Tentativas existentes continuam consultáveis
para reconciliação em seu ambiente de origem; desabilitar sandbox não prova falha.

## Assinatura e custos

Os contratos/gateways aceitam mainnet para preparação e validação testáveis com
transport fake. **A criação de Treasury com chave local e o resolver de chaves
locais recusam mainnet com `DELEGATED_SIGNER_REQUIRED`.** A integração Privy e
seus gates humanos/técnicos continuam pendentes; trocar variáveis não libera
pagamentos reais. Não há fallback para uma seed Devnet ou para funding sandbox.

No provisionamento mainnet o fee payer deve ser a própria Treasury. Na transferência
o mesmo signer é autoridade e pagador; SOL deve cobrir taxa estimada e rent das ATAs
ausentes. Falta de SOL/USDC não cria crédito ou liquidação. Administrador deve
financiar externamente USDC e SOL depois de validar a carteira e sua rede.

Não alterar o `.env` atual para mainnet enquanto as tarefas Privy, barreira de
revogação/envios em voo e aceite operacional não estiverem concluídas. Nenhuma
chamada RPC mainnet ou transferência foi executada nesta implementação; os testes
geram assinaturas somente com chaves efêmeras e respostas simuladas.

Verificação: testes unitários de ambiente, RPC e pagamentos; teste HTTP
`mainnet-isolation`; integração `network-isolation` em banco PostgreSQL local.
