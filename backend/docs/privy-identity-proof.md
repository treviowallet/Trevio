# Identidade e carteira Privy no aplicativo

Atualizado em 04/11/2026. O fluxo usa os servidores normais do produto.

## Executar

Em backend: npm run dev. Em frontend: npm run dev.
Abra http://localhost:8443/login, entre com o administrador original, selecione
uma empresa aprovada, use Open workspace e abra Accounts no menu.
A API usa sua porta normal configurada no ambiente (localmente 3000).
Nao existe servidor separado na porta 3001, launcher especial ou rota de prova.

A configuracao da carteira fica em /app/:companyId/accounts durante o desenvolvimento.
O SDK Privy continua excluido do build de producao ate o aceite financeiro.
A conta Supabase, seu UUID, o controlador e a carteira existentes sao preservados.
Nenhuma carteira ou permissao e criada automaticamente ao fazer login.

## Contratos

- POST /onboarding/privy/identity verifica o vinculo Supabase e Privy.
- POST /onboarding/privy/wallet recebe prepare, inspect ou prepare-policy.
- A API completa exige empresa aprovada e papel ADMIN antes de consultar Privy.
- Cada chamada exige Bearer valido e email confirmado; o gateway confere o
  controlador real. O ID Privy nao substitui o UUID Supabase.
- Requests/respostas nao ficam em cache. Credenciais e erros brutos nao sao expostos.
- Os endpoints de desenvolvimento continuam ausentes em producao.

## Configuracao

Backend: PRIVY_APP_ID, PRIVY_APP_SECRET e credenciais do signer ja configuradas.
Frontend: VITE_PRIVY_APP_ID, VITE_API_URL, VITE_SUPABASE_URL e
VITE_SUPABASE_PUBLISHABLE_KEY. Somente os valores publicos entram no frontend.
O modo normal nao copia segredos nem le o ambiente privado do backend.
Supabase continua responsavel por login, confirmacao e recuperacao.

## Consentimento e limites atuais

O administrador inicia explicitamente a verificacao, a preparacao da carteira e
cada concessao/revogacao. A permissao atual e restrita a mensagens de teste com
prefixo e limite de 256 bytes. Nao habilita transferencias ou exportacao de chave.
A carteira e Devnet, sem dinheiro real, e nao e apresentada como Treasury de
producao. A integracao financeira 5.x/7.5 e o gate 2.5 continuam pendentes.

Diagnosticos opcionais em backend:

- npm run privy:check: conferir configuracao publica e quorum.
- npm run wallet:verify-signature -- --wallet WALLET_ID_PUBLICO --expect allowed
- npm run wallet:verify-signature -- --wallet WALLET_ID_PUBLICO --expect denied
- npm run wallet:verify-controller -- --wallet WALLET_ID_PUBLICO --mode check

Esses diagnosticos nao sao necessarios para iniciar o app. Referencia do
controlador existente: backend/.secrets/privy-proof-controller.json, ignorada
pelo Git; nao regrave nem remova esse arquivo para simplificar os nomes.

Procedimentos de consentimento, revogacao e recuperacao no
[tasks do piloto](../../openspec/changes/launch-approved-company-usdc-pilot/tasks.md),
[recuperacao do controlador](privy-controller-recovery.md) e
[transacao sign-only](privy-transaction-proof.md).
