# Identidade e seleção de empresa

## Estado implementado

O gateway atual valida access tokens do Supabase configurado. O cliente obtém
sessão por email/senha pelo backend em development/test ou diretamente no Supabase e envia
`Authorization: Bearer <token>` ao Fastify. Signup, login e refresh estão
disponíveis no Swagger nesses ambientes. O roteiro está em
[manual-development.md](manual-development.md).

Use publishable key para autenticação normal. A secret key opcional fica separada
para operações administrativas futuras; não é usada pelo gateway verificador.
O fluxo de autenticação adotado usa somente email e senha. Configure Site URL e Redirect URLs no Supabase para a confirmação de email.

O gateway usa `getClaims(token)` com assinatura verificada pelo SDK e complementa
issuer do projeto, audience `authenticated`, expiração, sub UUID, role Auth e
session_id UUID. Rejeita token service_role, máquina e identidade anônima. Nunca
usa getSession ou metadata para autorizar. O client não persiste sessão, não
renova tokens e cada chamada recebe explicitamente seu próprio token. `getUser`
consulta email verificado atual para aceite de convite.
Referências: [getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims)
e [getUser](https://supabase.com/docs/reference/javascript/auth-getuser).

Permissões ADMIN/EMPLOYEE vêm de Membership ACTIVE no PostgreSQL. Se existe uma
única Membership ativa, X-Company-Id pode ser omitido. Com várias, use o header
com UUID da empresa: ausência retorna `400 COMPANY_SELECTION_REQUIRED`. Header
inválido retorna 400; empresa sem vínculo ativo retorna 403, sem fallback.
Recursos conhecidos de outra empresa retornam 404 nas rotas de recursos.

## Rotas implementadas

`POST /companies` exige identidade válida sem Membership anterior. Body:
`{"legalName":"Minha empresa","displayName":"Trevio","timezone":"America/Sao_Paulo"}`.
Retorna 201 com id, dados e timestamps ISO. Company, Membership ADMIN e auditoria
são criadas no mesmo commit. `GET /company` exige Membership ativa e retorna a
empresa selecionada. `PATCH /company` exige ADMIN e aceita qualquer subconjunto
não vazio desses três campos. Timezone precisa ser IANA; mudar após consumo ou
expense autorizada retorna `409 TIMEZONE_MIGRATION_REQUIRED` e mantém histórico.

## Signup/login/refresh no Swagger

**Implementado.** Tasks 4.7–4.12 do
[plano de execução](../../openspec/changes/archive/2026-11-01-build-trevio-backend-mvp/tasks.md).
As três rotas são registradas em `NODE_ENV=development` e `test`;
em produção respondem 404. As rotas de negócio mantêm seus guards.

| Operação           | Corpo ilustrativo                                           | Resultado                                                           |
| ------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------- |
| POST /auth/signup  | `{ "email": "admin@example.com", "password": "SUA_SENHA" }` | 200 com usuário mínimo, sessão nullable e requiresEmailConfirmation |
| POST /auth/login   | `{ "email": "admin@example.com", "password": "SUA_SENHA" }` | 200 com usuário mínimo e sessão                                     |
| POST /auth/refresh | `{ "refresh_token": "SEU_REFRESH_TOKEN" }`                  | 200 com usuário mínimo e sessão renovada                            |

Login/signup não exigem Bearer ou `X-Company-Id`. Refresh recebe sua própria
credencial no corpo. Sessões contêm `access_token`, `refresh_token`, `token_type`
e expiração (`expires_in` e `expires_at`); usuário contém somente `id` e `email`.

Fluxo:

1. Executar signup com email e senha de uma conta de teste.
2. Se houver confirmação exigida e sessão null, confirmar o email pelo fluxo
   Supabase configurado. O backend não auto-confirma o cadastro nem emite JWT.
3. Executar login e copiar `session.access_token`.
4. Colar somente o token em `Authorize → supabaseBearer`, sem escrever Bearer.
5. Criar empresa ou selecionar uma já vinculada e seguir os cadastros com
   `X-Company-Id`.
6. Quando necessário, enviar o refresh token atual ao endpoint de renovação e
   guardar os novos tokens. Atualizar manualmente o access token em Authorize;
   o Swagger não renova nem altera a autorização sozinho.

Signup cria identidade Auth. Company e Membership ADMIN são criadas juntas em
`POST /companies`; Membership EMPLOYEE depende de convite aceito com email
atual verificado. Nenhuma rota de sessão aceita role, metadata administrativa,
companyId ou redirect arbitrário.

Clients de signup/login/refresh são independentes por operação, com
publishable key, persistência e renovação automática desabilitadas e timeout.
Eles não alteram o client verificador de JWT. Respostas são no-store; email,
senha e tokens não aparecem em logs/auditoria.

Erros: 400 para entrada inválida, 401 para credenciais/refresh
inválidos, 403 para confirmação exigida, 429 para limite de tentativas e 502/504
para falha/timeout do provedor. Cadastro repetido preserva o comportamento seguro
do Supabase; uma resposta 200 não garante criação de uma identidade nova.

| Código                          | HTTP | Significado                                                       |
| ------------------------------- | ---- | ----------------------------------------------------------------- |
| `VALIDATION_ERROR`              | 400  | Corpo inválido ou campos adicionais, como role/metadata/redirect. |
| `PASSWORD_REQUIREMENTS_NOT_MET` | 400  | Política de senha recusada pelo provedor.                         |
| `AUTH_SIGNUP_REJECTED`          | 400  | Cadastro recusado, sem divulgar existência de conta.              |
| `INVALID_CREDENTIALS`           | 401  | Email/senha inválidos.                                            |
| `INVALID_REFRESH_TOKEN`         | 401  | Refresh inválido, expirado ou revogado.                           |
| `EMAIL_CONFIRMATION_REQUIRED`   | 403  | Provedor exige confirmar o email antes do login.                  |
| `AUTH_RATE_LIMITED`             | 429  | Limite local de tentativas ou limite do Supabase.                 |
| `AUTH_UNAVAILABLE`              | 502  | Falha de rede/provedor ou resposta de sessão inválida.            |
| `AUTH_TIMEOUT`                  | 504  | Prazo de autenticação excedido, com cancelamento da chamada.      |

Limite padrão: 10 requisições de Auth por IP/instância em 60 segundos, incluindo
tentativas inválidas. Variáveis `AUTH_RATE_LIMIT_MAX` e `AUTH_RATE_LIMIT_WINDOW_MS`
permitem ajustar o ambiente de desenvolvimento. O IP vem da conexão; headers
de proxy não são confiados. Esse limite é local à instância e complementa os
limites do Supabase. `AUTH_REQUEST_TIMEOUT_MS` controla o prazo (default 5000).
Credenciais administrativas não são necessárias. Produção responde 404 para as
três rotas.

Configurar Email, política de senha, confirmação e redirects permitidos antes
da validação real. O email de confirmação do Supabase Auth é independente de
`SMTP_HOST` e da outbox de convites do backend. Duas contas confirmadas permitem
testar ADMIN/EMPLOYEE. Testes fake não comprovam login ou entrega remota de email.

Referências: [signup](https://supabase.com/docs/reference/javascript/auth-signup),
[login](https://supabase.com/docs/reference/javascript/auth-signinwithpassword) e
[refresh](https://supabase.com/docs/reference/javascript/auth-refreshsession).

## Preparação operacional do Auth

Atualização desta entrega: uma identidade real fornecida pelo usuário autenticou
com HTTP 200, email confirmado e claims verificadas pelo gateway existente. Sem
Membership, `GET /company` respondeu 403, preservando o guard. O usuário confirmou
Site URL/Redirect URLs em `http://localhost:5173`. Uma tentativa de signup com
senha curta foi recusada (422), identificando mínimo de seis caracteres no
provedor; não criou identidade ou dados de negócio. O fluxo normal de signup
continua sujeito à política do Supabase. Na continuação, o usuário desativou
Confirm Email no desenvolvimento; settings confirmou `mailer_autoconfirm=true`.
Duas identidades distintas fizeram login com 200 e email confirmado. A segunda
foi cadastrada como funcionário INVITED, mas não recebeu Membership EMPLOYEE:
a entrega aguarda SMTP. Nenhum email, senha ou token real foi registrado nessas docs.

Verificação real de 2026-10-08: o endpoint público de settings Auth respondeu
200, com provedor Email habilitado, signup permitido e confirmação de email
exigida na consulta inicial, anterior à mudança operacional descrita acima.
A consulta inicial, anterior à criação da conta informada pelo usuário,
não encontrou usuários confirmados com senha. O login posterior e a confirmação
dos redirects concluíram a preparação da task 0.3. A parcela de cadastros/guards
de 4.13 passou com bloqueio SMTP registrado; aceite e fluxo completo de 14.2
continuam pendentes.

No Dashboard do projeto de desenvolvimento:

1. Em Auth, mantenha o provedor Email habilitado. No desenvolvimento atual,
   Confirm Email está desativado por escolha do usuário. Em ambientes com essa
   opção habilitada, execute a confirmação antes do login; o backend acompanha
   a política do provedor.
2. Confira e registre a política de senha do projeto: comprimento mínimo e
   requisitos de caracteres. Use senhas exclusivas para as contas de teste;
   senhas/tokens não devem ser enviados no chat ou versionados.
3. Configure Site URL e a allowlist de Redirect URLs de desenvolvimento para
   `http://localhost:5173`, o `FRONTEND_URL` atual. Evite wildcard/arbitrary
   redirects. Essas configurações precisam ser conferidas no Dashboard porque
   o endpoint público consultado não as retorna.
4. Separe dois endereços de email que você controla, um para ADMIN e outro
   para EMPLOYEE. Cada pessoa deve cadastrar email/senha pelo Supabase Auth,
   confirmar o email recebido quando exigido e depois fazer login pelo Swagger,
   conforme o roteiro acima. Não use credencial administrativa para contornar
   a confirmação.
5. Signup não cria dados de negócio: a primeira identidade cria sua empresa
   para receber ADMIN. A segunda faz login com o endereço convidado e aceita
   o convite para receber EMPLOYEE.

O email de confirmação é enviado pelo Supabase Auth e depende da configuração
operacional daquele serviço. `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` e
`INVITATION_FROM` configuram exclusivamente os convites enviados pela outbox do
backend; atualmente esse SMTP está ausente. Configurar um serviço não configura
o outro. Nunca registrar conteúdo de emails, senhas ou tokens nas evidências.

## Entrega futura: signup com confirmação via Brevo

Decisão do usuário em 2026-10-09: adiar o fluxo E2E de signup novo com confirmação
por email. O gate atual da Task 14.2 aceita as contas existentes e as evidências
reais de login, convite/aceite e expense. As pendências mencionadas nos relatos
históricos acima devem ser lidas com essa revisão de escopo.

Na entrega futura:

- Configurar Brevo como SMTP customizado do Supabase Auth, com remetente/domínio,
  credenciais, templates e redirects corretos. A confirmação e a identidade
  continuam sendo geridas pelo Supabase Auth.
- Validar cadastro de conta nova, recebimento do email, confirmação e login;
  registrar evidências sanitizadas sem expor links de confirmação ou tokens.
- Verificar ausência de acesso antes da confirmação, reenvio, link inválido ou
  expirado e falhas de entrega.
- Se Brevo também enviar os convites da outbox, configurar e validar esse fluxo
  separadamente. As variáveis SMTP do backend não configuram o SMTP do Auth.

Referência: [SMTP customizado do Supabase, incluindo Brevo](https://supabase.com/docs/guides/auth/auth-smtp).

Nesta revisão, nenhuma configuração de Supabase/Brevo ou regra de acesso foi
alterada. As rotas signup/login/refresh já implementadas continuam disponíveis
nos ambientes previstos; a entrega externa de email ainda não foi validada.

## Matriz de permissões

- Público: GET /health, documentação Swagger/OpenAPI e signup/login/refresh somente em development/test. As rotas de negócio protegidas exigem JWT.
- Identidade sem empresa: POST /companies e POST /invitations/accept. O aceite
  consulta getUser/email atual verificado; não há bypass genérico.
- ADMIN: empresa, funcionários, convites, Treasuries, budgets, policies, categorias,
  contas, dashboard corporativo, topups e sandbox da empresa autorizada.
- EMPLOYEE: empresa selecionada, própria conta, próprias despesas/transações/export
  e métricas individuais; sem saldos globais ou dados dos colegas.
- Worker: somente WORKER_SECRET, sem permissão por JWT/Membership.

Cada módulo registra a verificação própria de identidade/empresa/papel. As únicas
exceções de onboarding são registradas explicitamente; módulos financeiros sempre
exigem Membership. A factory de teste pode injetar um AuthGateway fake; essa opção
não é variável de ambiente e o bootstrap usa o gateway Supabase real.

Evidência local: JWTs RSA assinados contra JWKS fake testam o SDK real, inclusive
assinatura divergente/expiração/outro projeto/máquina. HTTP com PostgreSQL real e
gateway fake valida onboarding, rollback, seleção e permissões. Não representa
login por email/senha ou configuração de um projeto remoto já verificados.

## Exclusão de conta pessoal

DELETE /me/account exige Bearer, email confirmado pelo formulário e senha atual
verificada no Supabase. UUID vem da identidade, nunca do body. SUPABASE_SECRET_KEY
fica somente no servidor e já está configurada neste ambiente. A operação recusa
último ADMIN e ADMIN de empresa com Treasury, até resolver responsabilidade e
custódia; não deve ser usada para apagar empresa ou reiniciar histórico financeiro.

O commit local bloqueia a identidade, desativa memberships/Employee, incrementa
epoch, revoga convites pendentes por email e remove perfil pessoal. Registros
empresariais/financeiros permanecem. Chamadas externas ocorrem após o commit.
Falha retorna PENDING e mantém a intenção; não restaurar vínculos para fazer retry.

O próprio usuário pode tentar concluir novamente na confirmação. Se o JWT expirar
ou a resposta se perder, o agente/operador pode executar no ambiente privado:

    npm run account:deletion:resume -- --user-id UUID

Esse comando somente retoma uma intenção já confirmada. Recusa UUID sem intenção,
não escolhe nova conta para exclusão e nunca remove registros financeiros. Verificar
DELETED/completed_at antes de reportar conclusão. Não remover tombstones, pois
impedem reativação por JWT antigo e gravações concorrentes. Não executar testes de
exclusão nas contas reais do usuário; integrações usam SDK falso/banco descartável.
