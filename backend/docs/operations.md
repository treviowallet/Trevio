# Instalação e operação do backend

## Ambientes e pré-requisitos

API Docker `trevio-backend` usa o Supabase de desenvolvimento do `.env`, role
trevio_runtime e TLS verificado. PostgreSQL `trevio-postgres-test` atende somente
fixtures/suites locais em 127.0.0.1:55432/trevio_test. Estar com Docker Desktop
aberto não significa que os containers estejam rodando: consulte compose ps.
Nunca copie a URL Supabase para TEST_DATABASE_URL nem rode seed/reset nele.

Para novo alvo, copie `.env.example` para `.env` e preencha secrets server-side.
Use URL direta/Session administrativa em DIRECT_DATABASE_URL para migrations;
DATABASE_URL usa role restrita, direta/Session no container persistente e
Transaction pooler na Vercel. O nome de banco remoto costuma ser postgres;
o schema é trevio. DB_SSL=verify e DB_SSL_CA quando necessário. Execute migrations
explicitamente como owner e depois `sql/security.sql` no mesmo alvo; configure
LOGIN/senha da role runtime por canal seguro. Confira RLS/grants, exclusão do
schema trevio da Data API e recusa de anon/authenticated.
[Detalhes e evidências](database.md).

Checklist operacional (recursos do backend já implementados não substituem esses
pré-requisitos):

- Auth: SUPABASE_URL/publishable key do mesmo projeto; Email/senha habilitado,
  signup permitido e política de senha conferida. Site URL e Redirect URLs devem
  permitir somente FRONTEND_URL e destinos autorizados. Confirm Email acompanha
  a política do ambiente; quando exigida, confirmar antes de login/aceite. Há
  endpoints /auth/signup/login/refresh em development/test; produção usa o SDK
  Supabase no cliente. Nunca fabricar JWT nem bypass de email verificado.
- Convites: SMTP_HOST/PORT/USER/PASSWORD e INVITATION_FROM; credenciais em par.
  Esse SMTP é da outbox, separado do envio de confirmação do Supabase Auth.
  Sem SMTP, funcionário/conta ficam cadastrados e entrega permanece recuperável.
  Teste envio para endereço controlado e aceite autenticado; polling não aceita
  convite nem confirma pagamento.
- Signers legados, somente Devnet: TREASURY_KEY_ENCRYPTION_KEY (32 bytes base64) e funding signer cifrado
  em SANDBOX_FUNDING_SIGNER_FILE, com referência correspondente. Preserve arquivos
  e chave mestra. SOLANA_NETWORK=devnet e mint USDC
  `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
  SOL paga taxas; USDC financia topups; uma moeda não substitui a outra.
  `npm run funding:create` é apenas para gerar um novo financiador em novo setup,
  nunca para substituir o signer que já tem fundos/assinaturas.
- Worker: WORKER_SECRET independente do JWT, PIX_MODE=sandbox,
  PIX_SANDBOX_EVENT_SECRET, taxas/rate/TTLs, RPC estável e histórico disponível.
  [Pix/recuperação](topups.md), [Solana](solana.md), [Cron](cron.md),
  [configuração Vercel](../vercel.json).

## Comandos locais

Na raiz backend, Node 24/Docker Compose disponíveis:

```powershell
npm ci
npm run prisma:generate
npx prisma validate
npm run build
docker compose config --quiet
docker compose build
```

Instalação e generate não aplicam migrations. Para **novo alvo explicitamente
identificado**, aplique somente as migrations versionadas e configure grants:

```powershell
docker compose run --rm api npm run db:deploy
```

O comando acima altera o alvo de DIRECT_DATABASE_URL; não é check de rotina.
`prisma migrate dev` é para autoria de migration em banco próprio, não operação
de Supabase compartilhado. Não usar migrate reset em ambiente financiado.

Uso diário da API já preparada:

```powershell
docker compose up -d api
docker compose ps
Invoke-RestMethod http://127.0.0.1:3000/health
docker compose logs --tail 30 api
docker compose stop api
docker compose start api
```

Health é liveness HTTP. Prontidão exige query runtime real com role/TLS,
Auth e RPC próprios; veja as evidências separadas. Recrie API após mudar env;
watch atualiza código, porém não substitui env injetado no container.

Checks e suites isoladas:

```powershell
npm run format:check
npm run lint
npm run typecheck
npm run build
npx prisma validate
npm run prisma:generate
npm test
npm run smoke:server
node scripts/verify-vercel.mjs
npm run test:db:up
npm run test:integration:local
$env:TEST_DATABASE_URL='postgresql://test:test@127.0.0.1:55432/trevio_test'
npm run db:seed:test
```

O runner local injeta DATABASE_URL/DIRECT_DATABASE_URL somente no processo filho,
valida loopback e sufixo _test e aplica migrations. `.env` da API permanece intacto.
Seed explícito cria duas empresas de referência sem Auth, wallets ou fundos.
Para provar migrations do zero, um novo banco loopback com sufixo _test permite
repetir prepare/integration sem apagar o banco de desenvolvimento. O test container
usa tmpfs: uma recriação perde apenas seus dados descartáveis.

`npm run smoke:devnet` faz preflight; envio exige opção explícita e alvo conforme
[roteiro](solana-funding-smoke.md). Use os journals existentes para reconciliação;
não repita broadcast com nova assinatura por timeout. Evidências fake/locais não
substituem assinaturas finalized devnet.

## Monitorar, recuperar e reverter código

Monitore status/idade/lastError dos jobs, leases recuperadas, fences, observações
stale, outbox SMTP e pg_net conforme [workers](workers.md) e [Cron](cron.md).
UNKNOWN mantém reservas; PAYMENT_CONFIRMED mantém paidAt e providerReference.
Topup recovery exige prova onchain e ADMIN, conforme `npm run topup:resume`.

Para rollback operacional do piloto: suspender empresas afetadas bloqueia novas
assinaturas/broadcasts, mas o worker deve continuar reconciliando tentativas já
existentes e notificações. Não pausar todo o Cron como substituto do bloqueio.
Guardar backup do banco e journals; usar somente código compatível com schema,
admissão e delegação vigentes. Não retornar ao signer local como fallback Privy.
Não apague ou altere bytes assinados,
assinaturas, reservas, avaliações, pedidos pagos ou paidAt. Reconcilie todas as
assinaturas existentes antes de qualquer nova preparação. Uma transferência
finalized não é desfeita por git revert. Prefira migration corretiva compatível;
nunca downgrade destrutivo do ledger para combinar com um build antigo.

## Ensaio de dump e restauração

O agente pode verificar o procedimento sem acessar dados do Supabase:

```powershell
npm run test:db:up
$env:TEST_DATABASE_URL='postgresql://test:test@127.0.0.1:55432/trevio_test'
npm run backup:verify-local
```

O ensaio não carrega `.env` e recusa URL remota, porta diferente de 55432 ou usuário
diferente de test. Cria dois bancos novos com nomes aleatórios `*_test`, aplica
migrations, insere fixtures sintéticas, executa `pg_dump -Fc` e `pg_restore`, reaplica
`sql/security.sql` e compara contagens/digests de todas as tabelas de negócio e
ledger presente, além da validação das constraints. Remove somente os dois bancos
que criou e o dump temporário dentro do container de testes.

Isso valida restauração de dados/DDL do backend; não comprova restauração de Auth,
Storage, backups gerenciados do Supabase ou credenciais em outro provedor. No deploy,
usar backup próprio do ambiente e restaurar primeiro em destino vazio separado;
guardar credenciais de recuperação em cofre privado e aplicar grants revisados após
restore sem ACLs. Conferir Data API, invariantes e tentativas pendentes antes de
permitir novas operações. Nunca restaurar um snapshot antigo sobre pagamentos vivos.

## Arquivo privado de credenciais

```powershell
docker exec trevio-backend node --import tsx scripts/backup-development.mjs
```

Grava `.secrets/development-backup-<data>.json` com env efetivo, `.env`, senhas de
conexão, IDs/wallets, envelopes cifrados, journals e hashes de documentos. O comando
exibe só caminho/contagens. Guarde o arquivo em cofre privado; está fora do Git e
do contexto Docker. Contém material de recuperação, portanto não o envie para
Swagger/HTTP. Não substitui dump completo do PostgreSQL. Senhas de contas Auth
não são recuperáveis pela API: preserve as originais ou use recuperação oficial.
