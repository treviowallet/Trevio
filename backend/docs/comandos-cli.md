# Comandos do operador

Execute os comandos abaixo no PowerShell, a partir da pasta `backend`:

```powershell
cd C:\Users\Jonathan\Desktop\hackathon\trevio\backend
```

A CLI lê a configuração do `backend/.env`, incluindo a credencial privada `OPERATOR_DATABASE_URL`. Confira se ela aponta para o ambiente desejado. Os comandos retornam JSON; `status: BLOCKED` indica que a operação falhou.

## Consultar cadastros e aprovações

```powershell
# Empresas aguardando decisão (até 100)
npm run company:admission -- --list

# Empresas aprovadas, rejeitadas ou suspensas
npm run company:admission -- --list --status APPROVED
npm run company:admission -- --list --status REJECTED
npm run company:admission -- --list --status SUSPENDED

# Aceites prévios e empresas associadas (até 100)
npm run company:admission -- --list-approvals
```

A lista de empresas mostra o email de contato confirmado, nome, ID e status. Na lista de aprovações, `ACCEPTED_AWAITING_REGISTRATION` indica que o email foi aceito e a empresa ainda não foi cadastrada.

## Aprovar um email

```powershell
npm run company:admission -- --action approve --email cliente@exemplo.com --operator Jonathan --reason "Cliente aceito no piloto"
```

Se a empresa desse email já estiver pendente, o comando a aprova. Se ainda não existir, registra o aceite para uma futura empresa. É uma única aprovação por email e por empresa: o cliente ainda precisa confirmar o email e concluir o cadastro. O resultado `changed: false` indica que a decisão já estava vigente.

## Retirar aceite ainda não usado

```powershell
npm run company:admission -- --action revoke-preapproval --email cliente@exemplo.com --operator Jonathan --reason "Aceite retirado"
```

Esse comando não suspende uma empresa já aprovada. Para isso, use `suspend` abaixo.

## Decidir sobre empresa já cadastrada

```powershell
# Recusar empresa pendente
npm run company:admission -- --action reject --email cliente@exemplo.com --operator Jonathan --reason "Cadastro nao aceito"

# Suspender empresa aprovada
npm run company:admission -- --action suspend --email cliente@exemplo.com --operator Jonathan --reason "Operacao suspensa"

# Reativar empresa suspensa
npm run company:admission -- --action reactivate --email cliente@exemplo.com --operator Jonathan --reason "Revisao concluida"
```

As transições aceitas são: pendente → aprovada ou rejeitada; aprovada → suspensa; suspensa → aprovada. Para empresa legada, consulte o uso de `--company` e `--contact-email` em [Admissão privada de empresas](company-admission.md).

## Verificações úteis

```powershell
# Verifica a configuração de email de autenticação, sem enviar mensagem
npm run auth:email:check

# Verifica a configuração Privy disponível para o backend
npm run privy:check

# Confere isolamento das tabelas no Supabase Data API
npm run security:check-data-api
```

A decisão de admissão e a notificação são registradas juntas, mas uma resposta de aprovação da CLI não comprova a entrega do email. Para regras, detalhes de auditoria e solução de problemas, veja [Admissão privada de empresas](company-admission.md) e [Email Brevo](brevo-email.md).
