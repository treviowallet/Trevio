# Verificação de grants e probe opcional da Data API

Por decisão explícita do usuário em 2026-10-09, a Task 13.6 exige somente que
`has_schema_privilege(role, 'trevio', 'USAGE')` seja false para anon e
authenticated no Supabase configurado, incluindo PUBLIC e herança. A consulta
read-only retornou false para ambas. Evidência privada em
`.secrets/schema-usage-proof.json`; nenhum grant foi alterado.

Essa consulta fecha a 13.6 e a parcela correspondente da 14.3. Não demonstra
respostas HTTP do PostgREST. O probe abaixo continua disponível como verificação
opcional mais ampla, com alvo dedicado para preservar sua proteção operacional.
A suite PostgreSQL local também prova grants negados nas tabelas, inclusive
para UUIDs conhecidos e tabelas futuras.

Prepare um projeto exclusivo de testes com migrations e `sql/security.sql` por
comandos operacionais explícitos. Mantenha trevio fora de Exposed schemas.
Crie/login uma identidade Auth de teste real. Copie `integration-supabase.example`
para `.secrets/integration-supabase.env` e preencha projeto, URL/key/JWT e conexão
PostgreSQL do mesmo alvo. Essa conexão é somente para consultar grants; use TLS
verificado e CA quando necessário. Nunca coloque service_role/secret key no campo
publishable. Declare TEST_ONLY=true somente para alvo realmente dedicado.

```powershell
node scripts/verify-data-api.mjs
```

O script rejeita o Supabase de desenvolvimento, mismatch de projeto, JWT expirado,
credencial administrativa no lugar da publishable key e schema sem tabelas.
Confere o usuário no Auth, consulta metadata/grants em transação READ ONLY e tenta
SELECT limitado via Data API com publishable key e JWT, nos profiles public e
trevio, em todas as tabelas de negócio. Não cria empresa, fixture ou transação.
Migrations/seed/reset não fazem parte do script.

O arquivo de evidência salva somente metadata, nomes de tabela, status e códigos;
não guarda linhas de negócio, senhas ou tokens. Retornos de rede/credencial
inválida não são aceitos como prova de negação. Qualquer resposta 200 falha o gate.
Também exige grants de schema/tabela/coluna negados para anon/authenticated.

Sem alvo dedicado e JWT válido, somente esse probe opcional não pode ser executado.
Não alterar outro Supabase nem apresentar testes locais como remotos.
