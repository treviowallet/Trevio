# Brevo: identidade e emails da aplicação

A Trevio usa dois consumidores independentes da Brevo:

- Supabase Auth: confirmação de cadastro e recuperação de senha. SMTP e templates
  são configurados no painel Supabase; o provedor continua gerando e validando tokens.
- Backend: convites e notificações de admissão pela outbox, usando Nodemailer SMTP
  já existente. O worker entrega mensagens após o commit e retoma falhas com backoff.

No backend, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e
`INVITATION_FROM`. Use a senha/chave **SMTP** da Brevo; `BREVO_API_KEY` é outra
credencial e não ativa esse transporte. TLS é obrigatório e os logs não imprimem
corpo, senha ou tokens. O `.env.example` lista os nomes; não sobrescreva `.env`.

O domínio público informado para produção é `https://www.trevio.site`. Confirme
que `FRONTEND_URL`, Site URL e redirects do Supabase usam a origem correta e
callbacks exatos do frontend. O valor de desenvolvimento permanece local. Não
crie allowlist genérica de redirects nem use URL livre recebida do usuário.

Validar domínio/remetente e DNS na Brevo é diferente de preencher uma variável.
Jonathan informou que essas configurações podem já existir; a presença local e os
testes com transport fake não comprovam a configuração remota ou entrega externa.
Não enviar emails reais automaticamente durante testes de código.

## Aceite humano posterior

1. Confirmar domínio/remetente validado no painel Brevo e SMTP salvo no Supabase.
2. Cadastrar conta nova no produto, receber email, confirmar e testar recuperação.
3. Aprovar empresa e receber a notificação correspondente.
4. Criar convite para destinatário de teste autorizado e concluir aceite no produto.
5. Conferir que falha/retry de entrega preserva cadastro e decisão sem novo vínculo.

Registrar somente data, tipo de mensagem e resultado; nunca conteúdo do link de
confirmação, token de convite, senha ou credencial do provedor.
