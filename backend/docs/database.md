# PostgreSQL e Supabase

Diagnóstico remoto somente de leitura: `npm run security:check-data-api` no backend.
Com `-- --test-user`, também faz probes com JWT da conta local de testes já
autorizada em `.env.ui-test.local`, sem persistir sessão e encerrando-a localmente.
Usa `OPERATOR_DATABASE_URL` para metadados, consulta somente `limit=0` na Data API
e imprime contagens/códigos sanitizados. Não altera grants, RLS ou dados.
Pendências e evidências atuais: [OpenSpec](../../openspec/changes/launch-approved-company-usdc-pilot/tasks.md).

## Atualização de segurança — 2026-11-03

No projeto de desenvolvimento configurado, `public._prisma_migrations` teve RLS
habilitada e privilégios revogados de PUBLIC, anon, authenticated, service_role e
trevio_runtime. Owner postgres e as linhas do histórico foram preservados, com
impressão digital idêntica antes/depois. Probe público `select=id&limit=0` retornou
HTTP 401. Script: [proteção do ledger](../sql/protect-migration-ledger.sql).

Atualização de 04/11/2026: a migration de admissão
`20261101190000_company_admission` foi aplicada no banco de desenvolvimento por
`prisma migrate deploy`. A falta de `companies.access_status` causava P2022/42703
no onboarding. A consulta pelo runtime passou após a aplicação, retornando lista
vazia para uma identidade sem vínculos. Empresas existentes ficaram PENDING;
registros e histórico foram preservados, sem reset ou seed. O ledger protegido
continua sendo acessado somente pela conexão administrativa para migrations.

A pré-aprovação por email acrescentou `trevio.company_preapprovals` nas migrations
`20261104220000_company_preapprovals` e `20261104221000_preapproval_revocation_integrity`,
também aplicadas no desenvolvimento. RLS é forçada, sem grants a PUBLIC/anon/
authenticated/service_role. Runtime tem SELECT e UPDATE somente de consumed_at e
company_id, sem INSERT ou alteração de email/revogação. As permissões reais foram
conferidas por metadados; o teste com role restrita foi executado no PostgreSQL
descartável. Nenhum registro de cliente foi pré-aprovado durante essa verificação.

Em 05/11/2026, `20261105140000_one_company_per_email` acrescentou unicidade de
`companies.contact_email` e validação de normalização, após verificar ausência de
duplicatas no desenvolvimento. Contatos legados nulos permanecem válidos. A CLI
unificou o aceite por email para empresa pendente ou futura; repetir cadastro com
a mesma identidade ADMIN reutiliza o registro existente. Não houve reset ou seed.

O schema privado `trevio` contém os dados de negócio. UUIDs são gerados no PostgreSQL,
timestamps são `TIMESTAMPTZ`, dinheiro é `BIGINT`. FKs compostas validam empresa e
relações de origem; as migrations incluem CHECKs, índices de tentativas ativas e
triggers de histórico imutável. `SpendingAccountAssignment` preserva o Treasury de
cada expense mesmo quando a conta lógica é reatribuída.

Pagamentos EXPENSE_PAYMENT/SANDBOX_TOPUP são únicos por `(network, signature)`,
com índice parcial SQL válido em qualquer estado/empresa/Treasury. Depósitos são
únicos por `(network, signature, instructionIndex, treasuryId)`; CHECK exige índice
não negativo e finalidade. A chave composta consta no Prisma, e a unicidade parcial
de pagamentos consta na migration `20261007210000_blockchain_movement_identity`.
Essa migration posterior preserva a inicial e seus dados. Depósitos legados sem
índice/finalidade verificáveis impedem a aplicação até conciliação; não são apagados
ou preenchidos com um índice fictício. Consultas de pagamentos por assinatura
filtram seus tipos; depósitos são consultados por sua identidade completa.

`recordObservedDeposit` é a primitiva interna para persistência de observações
finalized dentro da transação do chamador. Ela confere empresa/Treasury, mint e
destino; INSERT com ON CONFLICT DO NOTHING recupera a mesma linha em replays
concorrentes sem sobrescrever valor, procedência ou horário da primeira observação.
Valor/procedência divergentes retornam `DEPOSIT_OBSERVATION_CONFLICT`. O scanner RPC,
checkpoint e exclusão da instrução de SANDBOX_TOPUP ainda pertencem à tarefa 12.2;
esta primitiva não expõe uma rota para criar depósitos nem fabrica saldo onchain.

## Próxima prioridade: verificar a conexão real

### Gate operacional atualizado nesta entrega

Tasks 0.1–0.5: query runtime real e leitura de negócio passaram com CA validado,
TLS verificado, role restrita e conexão administrativa separada. Migrations e
grants conferem; Auth por email/senha foi validado com uma identidade real, email
confirmado e mínimo de senha aplicado pelo provedor. Redirects fixos foram
confirmados pelo usuário. O PostgreSQL descartável loopback foi preparado e sua
suite passou (74 testes), sem alterar o `.env` Supabase da API.

O desenvolvimento dos endpoints de sessão está liberado. A segunda identidade e
a entrega SMTP continuam necessárias para concluir o roteiro real de convite e
EMPLOYEE. A correção sugerida do ledger público e a prova em projeto dedicado
de Data API permanecem separadas; worker existente e Docker ativo não comprovam
Solana ou liquidação. Os registros abaixo preservam o histórico anterior.

### Conexão e banco verificados — 2026-10-08, 15:00–15:05 BRT

O CA fornecido em `prod-ca-2021.crt` foi validado e seu PEM foi configurado em
`DB_SSL_CA`, mantendo `DB_SSL=verify`. O serviço foi recriado. A primeira query
após corrigir TLS revelou `28P01`: a URL runtime usava o usuário administrativo.
A configuração local foi corrigida para `trevio_runtime` no Session pooler
(porta 5432), preservando a senha runtime e `DIRECT_DATABASE_URL`.

A query Prisma dentro do container confirmou `current_user=trevio_runtime` e
schema `trevio` existente; uma leitura de negócio pelo client também passou.
`/health` e `/docs/json` retornaram HTTP 200, com as 32 operações atuais.
A task 0.1 está concluída; a falha TLS registrada abaixo é histórica e resolvida.

A task 0.2 também está concluída no Supabase de desenvolvimento configurado:

- Conexão administrativa separada respondeu como `postgres` no database
  `postgres`; runtime autentica como `trevio_runtime`.
- Migrations `20261007194000_initial` e
  `20261007210000_blockchain_movement_identity` aplicadas, com checksums SHA-256
  idênticos aos arquivos versionados. Neste destino, o ledger está em
  `public._prisma_migrations`; runtime não possui SELECT nesse ledger.
- As 25 tabelas de negócio são de `postgres`, com RLS habilitada e forçada.
  As 25 policies permitem exclusivamente `trevio_runtime`.
- Runtime tem LOGIN e USAGE no schema, sem CREATE, superuser, CREATEDB,
  CREATEROLE, INHERIT, BYPASSRLS, memberships herdadas ou TRUNCATE.
  SELECT/INSERT/UPDATE seguem o SQL de segurança; históricos não têm UPDATE,
  e DELETE é permitido somente em `policy_categories`.
- Default privileges de tabelas criadas por `postgres` em `trevio` concedem
  SELECT/INSERT ao runtime. `anon`/`authenticated` não possuem USAGE no schema,
  SELECT nas tabelas ou EXECUTE nas três funções de negócio.
- Data API com publishable key e `Accept-Profile: trevio` recusou acesso com
  HTTP 406 / `PGRST106`, confirmando schema fora da exposição dessa interface.

Não foi necessário aplicar migrations ou grants; não houve reset/seed remoto.

**Alerta adicional informado pelo usuário:** `public._prisma_migrations`
está sem RLS e as roles `anon`/`authenticated` têm SELECT. A consulta de
contrato pela Data API com `select=id&limit=0` retornou HTTP 200, sem ler
registros. O bloqueio do schema `trevio` descrito acima não protege o ledger
em `public`. A role runtime permanece sem SELECT nesse ledger.

Correção sugerida para revisão: habilitar RLS em `public._prisma_migrations`,
sem policies públicas, e revogar os privilégios de PUBLIC, `anon`,
`authenticated` e `trevio_runtime`. Manter o owner `postgres` e a conexão
administrativa de migrations; essa role possui BYPASSRLS. A correção do ledger
não foi aplicada nesta consulta, que pediu resumo e sugestões para o lint.

**Próximo bloqueio, task 0.3:** settings públicos de Auth responderam 200,
com email e signup habilitados e confirmação exigida. Não há identidades com
email confirmado e senha cadastrada no momento da consulta. Política de senha
completa e Site URL/Redirect URLs não podem ser verificados pelo endpoint público;
o processo não possui acesso administrativo de gerenciamento do Supabase.
O redirect de desenvolvimento previsto é `http://localhost:5173`, derivado de
`FRONTEND_URL`. SMTP dos convites do backend não está configurado.
Confira o procedimento em [auth.md](auth.md#preparação-operacional-do-auth).
Tasks 0.3–0.5 continuam pendentes; esta prova não valida cadastros autenticados,
entrega de email ou Solana, nem substitui o projeto dedicado da task 13.6.

### Evidência de execução — 2026-10-08, 14:55 BRT

Revalidação da task 0.1 no container existente `trevio-backend`, sem alterar
credenciais, migrations ou dados:

- Container ativo, porta publicada em `127.0.0.1:3000` e código do backend
  montado em `/app`; dependências e client gerado usam volumes separados.
- `GET /health`: HTTP 200. `GET /docs/json`: HTTP 200, 32 operações.
- Configuração runtime: `DB_SSL=verify`; `DB_SSL_CA` ausente tanto no ambiente
  do container quanto no `.env` montado.
- Query de leitura pelo Prisma runtime: falhou com `P2010`. A leitura
  `SELECT 1` pelo mesmo pool PostgreSQL identificou a causa
  `SELF_SIGNED_CERT_IN_CHAIN`.
- `DIRECT_DATABASE_URL` está presente, mas sua conectividade, separação de role,
  migrations, schema e grants ainda não foram comprovados nesta execução.

**Bloqueio atual:** obter o CA de confiança do projeto Supabase, configurar seu
PEM completo em `DB_SSL_CA`, preservar `DB_SSL=verify` e recriar o serviço.
O procedimento está em [swagger.md](swagger.md#limites-atuais). Depois, repetir
a query runtime e verificar schema/migrations/privilégios da task 0.2.
As tasks 0.1 e 0.5 permanecem pendentes; health e OpenAPI não liberam os cadastros
sem essa prova de conexão. Não houve reset, seed, migration remota ou teste de
navegador nesta execução.

Tasks 0.1–0.5 do [plano de execução](../../openspec/changes/archive/2026-11-01-build-trevio-backend-mvp/tasks.md)
precedem as rotas de sessão e a validação dos cadastros. O container da API usa
Supabase de desenvolvimento; PostgreSQL descartável atende somente integração.

1. Conferir o container existente, porta e `/health`/`/docs/json`.
2. Comprovar query de leitura pelo pool runtime dentro do container. Health é
   liveness HTTP; Supabase Auth também usa um caminho independente do banco.
3. Confirmar schema trevio, migrations aplicadas e privilégios de trevio_runtime.
   Inicialização bem-sucedida não comprova essas condições.
4. Conferir conexão administrativa separada para migrations explícitas. Registrar
   pendências e identificar o destino antes de alterações; não fazer reset remoto.
5. Registrar somente status/códigos sanitizados, sem URLs com senha, tokens ou
   os valores do `.env`.

A query de 2026-10-08 falhou com `SELF_SIGNED_CERT_IN_CHAIN`. É evidência histórica
que deve ser revalidada; não comprova falha atual nem credenciais incorretas.
Mantenha `DB_SSL=verify`. Quando necessário, `DB_SSL_CA` recebe o conteúdo PEM
completo do CA de confiança do projeto, incluindo os delimitadores, e não um
caminho de arquivo. Consulte o [roteiro de certificado](swagger.md#limites-atuais).
Mudanças no `.env` exigem recriar o serviço para carregar novas variáveis;
o reinício do processo watch não atualiza o ambiente do container.

Essa verificação libera os cadastros antes de Solana, Pix ou deploy. Aprovação
financeira com fundos reais continua dependendo de provisionamento e publicação
de saldo conciliado nas tasks 10.1–10.5 e 12.1.

## Aplicação e migrations

`DATABASE_URL` é a conexão runtime e deve autenticar como `trevio_runtime`, nunca
como `postgres`. Para o container local, que é um backend persistente, prefira a
conexão direta; use Session pooler se sua rede não alcançar o endpoint IPv6
direto. Para o deploy serverless planejado na Vercel, configure o runtime com
Transaction pooler em uma variável de ambiente própria do deploy. O Transaction
pooler atende conexões curtas e não é o modo indicado para o processo persistente
do container de desenvolvimento.

`DIRECT_DATABASE_URL` é usada somente pelo Prisma CLI/migrations e autentica como
a role que criou os objetos, normalmente `postgres`. Prefira a conexão direta;
Session pooler é alternativa para rede IPv4. Não execute migrations usando o
Transaction pooler.

No Supabase, as connection strings normalmente apontam para o database `postgres`.
Isso não é o schema de negócio: o Prisma declara `trevio` em `schema.prisma` e o
adapter de runtime também seleciona `trevio`. Copie host, porta e formato de
usuário do Dashboard em **Connect**. Em pooler compartilhado, o usuário inclui a
referência do projeto; em conexão direta, é o nome da role.

A role runtime não pode ser dona de tabelas, superuser, BYPASSRLS ou herdar outra
role. Não coloque a conexão administrativa de migrations na configuração runtime.

Após revisar o destino explícito e aplicar `npm run db:deploy`, execute
`sql/security.sql` como a mesma role que criou os objetos. O SQL não guarda senha e
cria `trevio_runtime` inicialmente NOLOGIN. Faça estes passos no Dashboard do
Supabase: abra **SQL Editor → New query**, cole o conteúdo de `sql/security.sql`
e clique em **Run**. Depois, em outra query, habilite login e defina uma senha
forte para a role:

```sql
ALTER ROLE trevio_runtime WITH LOGIN PASSWORD 'SENHA_ALEATORIA';
```

Substitua o texto de exemplo por uma senha aleatória e mantenha a mesma senha na
`DATABASE_URL` (codifique caracteres especiais para URL). O editor executa como
role administrativa. Mantenha essa senha fora do Git.
Reaplique o script após novas migrations: default privileges são da role criadora,
não de todas as roles, e novos objetos precisam da revisão de grants/RLS.

Runtime recebe SELECT/INSERT/UPDATE nas tabelas mutáveis, somente SELECT/INSERT no
histórico e DELETE apenas nas associações substituíveis de categorias da policy.
Não recebe DDL, TRUNCATE, alteração de permissões ou acesso a `_prisma_migrations`.
RLS permite acesso exclusivamente a `trevio_runtime`; a API aplica Membership,
empresa e titularidade. RLS desta conexão não usa o JWT do usuário.

## Bloquear acesso direto pelo frontend

No Supabase, mantenha `trevio` fora de **Settings → Data API → Exposed schemas**.
Não use `.schema('trevio')` no frontend. O SQL revoga USAGE/DML/EXECUTE de PUBLIC,
anon, authenticated e service_role, e não cria policies para essas roles. Uma
publishable key ou JWT de usuário não deve retornar dados de negócio, mesmo se
alguém adicionar o schema à lista por engano. A chave Auth continua sendo usada
para login; acesso aos dados passa pelo Fastify.

O PostgreSQL concede EXECUTE de funções a PUBLIC por padrão global. Um REVOKE em
default privileges limitado ao schema não remove esse padrão global; o script
revoga EXECUTE das funções existentes e USAGE do schema. Reaplique-o após DDL em
vez de alterar defaults globais de outros schemas do projeto.

Referências: [schemas na Data API](https://supabase.com/docs/guides/api/using-custom-schemas),
[RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) e
[default privileges PostgreSQL](https://www.postgresql.org/docs/16/sql-alterdefaultprivileges.html).

## Testes de integração

### PostgreSQL descartável preparado

`compose.test.yaml` mantém o container `trevio-postgres-test` separado da API,
com PostgreSQL 17, porta loopback `127.0.0.1:55432`, database `trevio_test` e dados
em tmpfs. Credenciais `test/test` são exclusivas desse banco local descartável.
Parar o container descarta seus dados; não use esse serviço para a API.

```bash
npm run test:db:up
npm run test:integration:local
```

O segundo comando define variáveis próprias para seu processo, valida o destino
antes de DDL e aplica migrations com `schema=trevio`, mantendo também o ledger
local dentro desse schema. Não sobrescreve o `.env` da API nem utiliza as URLs
Supabase. `TEST_DATABASE_URL` explícita pode substituir o destino somente se
passar pelo guard loopback `*_test`.

Para preparar apenas migrations com uma URL de teste já configurada no processo,
use `npm run test:db:prepare`. Seed continua explícito em `npm run db:seed:test`.
Remova o ambiente descartável com `npm run test:db:down` quando terminar.

Evidência nesta entrega: as duas migrations foram aplicadas do zero e **74/74
testes PostgreSQL passaram**, incluindo constraints, grants, isolamento,
concorrência, reservas, leases e recuperação. Os guards de seed/fixtures e do
preparo recusam destinos remotos antes de qualquer alteração. Esse PostgreSQL
não possui Auth/PostgREST; a prova dedicada de Data API da task 13.6 permanece
separada da consulta de desenvolvimento registrada acima.

Os testes de integração precisam de um PostgreSQL descartável local, separado do
projeto Supabase que a API usa. A suite valida que o destino é loopback e o nome
do banco termina em `*_test`; no processo das suites, nunca configure `TEST_DATABASE_URL` ou
`DIRECT_DATABASE_URL` com as URLs do Supabase. O caminho único do Docker Compose
para executar a API é conectado ao Supabase de desenvolvimento, e os testes
unitários/HTTP não precisam de banco. As fixtures da suite de integração têm
empresas/UUIDs independentes e não criam usuários Auth ou fundos. O PostgreSQL
local também não executa PostgREST; provar a Data API exige um projeto Supabase
dedicado.

`npm run db:seed:test` é um seed explícito e repetível, restrito a TEST_DATABASE_URL
loopback `*_test`. Cria duas empresas com categorias e funcionários INVITED, sem
Membership, usuários Auth, wallets ou saldos. Não é executado no postinstall,
build ou migrations e não pode provisionar um ambiente real. O ambiente real usa
onboarding autenticado; as fixtures detalhadas da suite são independentes desse seed.

## Perfis de onboarding — migration 20261106120000

A migration aditiva cria trevio.user_profiles (por UUID Auth) e
trevio.company_registrations (uma linha por Company). Não altera identidades,
aprovações, memberships ou histórico financeiro. Foi aplicada no Supabase de
desenvolvimento por migrate deploy, sem reset/seed; são sete migrations.

As duas tabelas têm RLS forçada; PUBLIC/anon/authenticated/service_role não
recebem acesso Data API. trevio_runtime recebe SELECT/INSERT/UPDATE explícitos,
sem DELETE. Cadastro de empresa e registro são transacionais. Edição privada
exige ADMIN ativo e revisão atual, preservando contactEmail e accessStatus.
Não há endpoint para excluir empresas ou histórico.

Conferência Data API após a migration: 29 tabelas verificadas, zero sem RLS,
zero grants Data API e 29 recusas esperadas para chave pública e JWT de teste.

## Exclusão pessoal — migration 20261106180000

Migration aditiva aplicada ao desenvolvimento sem reset/seed; oito migrations.
account_deletions guarda apenas UUID Auth, requested_at e completed_at. Tem RLS
forçada e grants SELECT/INSERT/UPDATE somente para runtime, sem acesso Data API.
user_profiles ganha DELETE para remoção do perfil pessoal; isso é uma exceção
explícita para perfil, sem DELETE de empresa/cadastro fiscal/histórico financeiro.

Triggers em memberships/employees/user_profiles usam advisory lock por identidade
e rejeitam reativação posterior à intenção confirmada. A rotina de exclusão trava
empresas em ordem antes do lock da identidade, confere último ADMIN/Treasury e
preserva auditoria. AccessControl consulta a intenção em cada autenticação da API,
impedindo reutilizar JWT que ainda não expirou. Apenas a rota de exclusão pode
retomar a própria intenção, sem restaurar acesso operacional.

Data API após esta migration: 30 tabelas verificadas, zero sem RLS/grants indevidos,
30 recusas esperadas tanto para publishable quanto para JWT autenticado de teste.
