# Funcionários, contas e convites

## Cadastro administrativo

`POST /employees` exige Membership ACTIVE/ADMIN na empresa selecionada e retorna 201. Exemplo com policy existente:

```json
{
  "name": "João",
  "email": "joao@example.com",
  "department": "Finance",
  "jobTitle": "Analyst",
  "treasuryId": "UUID",
  "policyId": "UUID",
  "spendingAccountName": "João spending account"
}
```

Use exatamente um de `policyId` ou `policy` (objeto do POST /policies). Empresa,
Treasury, policy e categorias da policy são verificados no mesmo cadastro. Employee,
policy nova quando escolhida, SpendingAccount, atribuição histórica, Invitation,
outbox e auditoria são gravados no mesmo commit. Falha em qualquer vínculo reverte
tudo. Nome e metadados usam trim/NFC; email trim/lowercase e unicidade por empresa.
Duplicidade retorna 409 EMPLOYEE_EMAIL_CONFLICT, sem deixar policy nova órfã.

Employee começa INVITED, sem authUserId ou Membership. Conta lógica é única por
funcionário e não é uma wallet pessoal. Pode ser cadastrada antes de a Treasury
ficar operacional; o estado dessa origem será validado antes de autorizar gasto.
Department/jobTitle são metadados profissionais e não concedem papel ADMIN.

DTO inclui id, nome, email, department/jobTitle, status, policyId, spendingAccount
e timestamps. Não inclui token/hash de convite, chaves ou envelopes.

## Consulta e edição

- `GET /employees`: ADMIN, `{ items, nextCursor }`, limit 1–100 (default 50),
  cursor UUID, filtro status INVITED/ACTIVE/INACTIVE.
- `GET /employees/:id`: ADMIN, detalhe e conta lógica atual.
- `PATCH /employees/:id`: ADMIN, subconjunto não vazio de name, email, department,
  jobTitle, status ACTIVE/INACTIVE e policyId. Mudança de periodicidade usa
  `periodTransition: { preserveConsumption: true }`, preservando consumo.
- `GET /spending-accounts`: ADMIN lista a empresa; EMPLOYEE recebe somente a
  própria conta. Paginação limit/cursor e filtro employeeId, sem consulta de colegas.
- `PATCH /spending-accounts/:id`: ADMIN, name/status/treasuryId da própria empresa.

Reatribuir Treasury cria uma nova SpendingAccountAssignment, incrementa revision
e mantém todas as atribuições anteriores. Expenses/reservas existentes continuam
com Treasury e atribuição originais. Alterações relevantes incrementam o epoch
de autorização; pagamento já assinado continua conciliado pelo worker.

Desativar Employee bloqueia novas autorizações e revoga convites pendentes, sem
apagar gastos, reservas ou jobs. Não ativa cadastro sem identidade aceita:
status ACTIVE sem authUserId retorna 409 INVITATION_ACCEPTANCE_REQUIRED.

Email pode mudar antes do aceite; isso revoga convites anteriores e enfileira outro
para o endereço novo. Email de cadastro já associado retorna 409
EMPLOYEE_EMAIL_REBIND_REQUIRED: mudar identidade requer migração explícita do
vínculo verificado, sem simplesmente trocar um campo e conceder acesso a outra pessoa.

## Convite e entrega após commit

O cadastro já cria um convite. `POST /employees/:id/invitations` permite ADMIN
reconvidar cadastro ainda não associado: retorna 201 com id, employeeId, email,
status, expiresAt e createdAt. Revoga convites pendentes anteriores e suas leases,
com auditoria. Employee sem identidade fica INVITED mesmo se estava INACTIVE.
Cadastro já associado retorna 409 EMPLOYEE_ALREADY_BOUND.

Token usa 32 bytes aleatórios em base64url (43 caracteres). Invitation guarda
apenas SHA-256, email, expiração e estado. Outbox guarda o token em AES-256-GCM com
AAD exclusivo de finalidade/empresa/employee/invitation; não usa envelopes de
Treasury como fallback. O token bruto não vai para DTO, auditoria ou logs.

O handler envia uma mensagem por lease, fora de transações SQL. SMTP usa Nodemailer,
TLS verificado (465 direto; demais portas STARTTLS obrigatório), sem debug de
conteúdo, sem acesso a arquivos/URLs e com deadline que cancela a conexão ativa.
Configure SMTP_HOST, SMTP_PORT, SMTP_USER/SMTP_PASSWORD quando exigidos e
INVITATION_FROM. Veja [opções oficiais de SMTP](https://nodemailer.com/smtp).

Falha/ausência de SMTP mantém o cadastro e o mesmo convite, com outbox WAITING e
backoff de 5–60 segundos. Retry não cria outro Employee/Invitation. Resposta SMTP
perdida pode causar entrega repetida do mesmo link; não duplica acesso. Sucesso,
revogação ou aceite removem o envelope do outbox. Perda da lease impede um sender
antigo de publicar DONE ou limpar o material do novo proprietário.

A entrega está integrada à rodada limitada com prioridade financeira do
[worker](workers.md); não há envio no POST /employees ou timer residente. Testes
usam transport fake e uma conexão local sem banner para verificar cancelamento;
nenhum email real foi enviado.

## Login por email/senha e aceite

Email usa link do frontend `${FRONTEND_URL}/invitations/accept#token=...`. O token
fica no fragmento, que não é enviado ao servidor HTTP. A futura tela de aceite
deve extrair o fragmento, removê-lo do endereço visível, solicitar login por email/senha e
enviar o token no corpo da API. Esta mudança não cria essa tela no frontend.

1. Admin cadastra o Employee e o outbox entrega o convite depois do commit.
2. Convidado cria uma conta Supabase por email/senha, se necessário, confirma o email e faz login com o endereço convidado.
3. Cliente envia `POST /invitations/accept`, `Authorization: Bearer <access_token>`
   e corpo `{ "token": "<token do fragmento>" }`; não precisa de Membership anterior.
4. API valida identidade e consulta `getUser` para email atual verificado antes de
   abrir transação. Mesmo domínio com outro email retorna 403 INVITATION_EMAIL_MISMATCH.
   Sem email verificado, 403 VERIFIED_EMAIL_REQUIRED. Expirado retorna 410; revogado, 409. Nenhum desses casos concede acesso.
5. Employee ACTIVE, vínculo da identidade, Membership EMPLOYEE, aceite e auditoria
   são confirmados atomicamente. Resposta 200: `{ companyId, employeeId, status: "ACCEPTED" }`.

Para testar no Swagger, use o access token da conta convidada em Authorize e
envie o token do convite no corpo de `POST /invitations/accept`. Obtenha a sessão
em `POST /auth/login`; se precisar cadastrar, use `POST /auth/signup` e confirme
o email antes. As rotas de sessão são exclusivas de development/test; contrato
e roteiro em [Auth](auth.md).

O template da task 4.14 orienta cadastro, confirmação de email e login por
email/senha no Supabase com o endereço convidado. Esclarece que abrir o link não
cria Membership; o acesso depende do aceite autenticado. Transport fake verifica
essas instruções e preservação do token no fragmento, TLS e fechamento da conexão.

Concorrência/retry pela mesma identidade recupera o mesmo resultado e uma Membership.
Outra identidade não pode reutilizar o convite aceito. Replay de aceite após revogação
da Membership não reativa acesso. ADMIN já ativo que aceita seu próprio cadastro
mantém o papel administrativo prévio; convite por si só cria/reabilita EMPLOYEE,
sem restaurar um privilégio ADMIN inativo. Um authUserId só pode vincular um Employee
por empresa, inclusive quando dois convites distintos chegam simultaneamente.

O roteiro pode ser exercitado por HTTP/CLI com um projeto dedicado e as credenciais
corretas. As suites locais validam o contrato com Auth fake/PostgreSQL real, não
afirmam que Supabase Auth por email/senha, SMTP ou ambiente remoto já estejam configurados.
