# E2E de desenvolvimento por HTTP

`npm run smoke:e2e:development -- <fase>` executa o fluxo com Auth, PostgreSQL e
RPC reais do ambiente de desenvolvimento. Usa servidor HTTP loopback temporário
e captura SMTP local com TLS; não encaminha emails. O `.env` da API permanece
intacto. Nenhum reset, seed, migration ou fixture remoto faz parte do script.

As contas confirmadas fornecidas pelo operador ficam em
`.secrets/supabase-users.json`, nas propriedades company e employee com email e
password. Sessões, IDs, snapshots, resultados e emails capturados ficam privados
em `.secrets`. Não apagar o journal `e2e-development.json`: ele preserva as
operações e suas chaves de idempotência durante retomadas.

Prepare um certificado local válido para localhost e 127.0.0.1. Por exemplo, com
OpenSSL instalado, no diretório backend:

```powershell
openssl req -x509 -newkey rsa:2048 -nodes -keyout .secrets/e2e-smtp-key.pem -out .secrets/e2e-smtp-cert.pem -days 2 -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
```

O receiver escuta somente 127.0.0.1:465 dentro do processo/container de teste.
O client mantém verificação de certificado; configure a CA antes de iniciar Node:

```powershell
docker exec -e NODE_EXTRA_CA_CERTS=/app/.secrets/e2e-smtp-cert.pem trevio-backend npm run smoke:e2e:development -- onboarding
docker exec -e NODE_EXTRA_CA_CERTS=/app/.secrets/e2e-smtp-cert.pem trevio-backend npm run smoke:e2e:development -- policies
docker exec -e NODE_EXTRA_CA_CERTS=/app/.secrets/e2e-smtp-cert.pem trevio-backend npm run smoke:e2e:development -- topup
docker exec -e NODE_EXTRA_CA_CERTS=/app/.secrets/e2e-smtp-cert.pem trevio-backend npm run smoke:e2e:development -- replay
docker exec -e NODE_EXTRA_CA_CERTS=/app/.secrets/e2e-smtp-cert.pem trevio-backend npm run smoke:e2e:development -- security
docker exec -e NODE_EXTRA_CA_CERTS=/app/.secrets/e2e-smtp-cert.pem trevio-backend npm run smoke:e2e:development -- restore
```

O roteiro retoma os cadastros da validação existente: empresa, dois Treasuries
ACTIVE, categoria, budget, policy e funcionário com conta lógica. Onboarding
faz login real, reconvite quando necessário, entrega pelo worker, aceite com
email atual verificado e replay. Signup de email já registrado é evidência
separada de rejeição; não prova criação de uma nova identidade.

Por decisão explícita do usuário em 2026-10-09, essas contas existentes são
aceitas no gate da Task 14.2. Signup novo com confirmação por email e entrega
externa via Brevo ficam para uma entrega futura; este roteiro não comprova esses
passos. O contrato das rotas Auth e a exigência de email verificado no aceite
continuam preservados. Plano em [Auth](auth.md#entrega-futura-signup-com-confirmação-via-brevo).

Policies altera somente os limites dos cadastros selecionados e registra os
valores anteriores. Exige saldo USDC conciliado e SOL para taxas no Treasury.
Os gastos usam o financiador como destinatário, cuja ATA já existe. Verifica
CONFIRMED com tentativa FINALIZED e slot, margem cumulativa, recusa por teto e
budget. Topup usa cotação de R$30,00 com taxas configuradas, evento sandbox,
entrega devnet e comparação exata do saldo no Treasury escolhido. GET e criação
de pedido sem evento não aumentam saldo.

Replay usa as mesmas operações, chaves e assinaturas, chamadas HTTP paralelas,
eventos repetidos e rodadas sobrepostas. Security verifica EMPLOYEE, outro vínculo
real, UUID conhecido, CSV/listagem e JWT ADMIN recusado no worker. Restore repõe
os limites anteriores por PATCH, preservando despesas e reservas históricas.

Em 2026-10-09, a primeira tentativa no Operating venceu durante o diagnóstico
do RPC e permanece incerta/reservada. O fluxo continuou no Reserve após retarget
da conta pela API; a reserva antiga participa do consumo individual. Não foi
apagada, cancelada nem reassinada para tornar o teste verde. O journal privado
preserva a origem histórica. Não executar policies com outro cenário financeiro
sem revisar esse estado; o script é um roteiro operacional, não uma suite de
fixtures descartáveis.

Os testes de queda após envio, lease expirada e último crédito usam PostgreSQL
loopback e gateways controlados. O replay real confirma ausência de novas
transferências, mas não injeta falha destrutiva no RPC/Supabase de desenvolvimento.
Resultados detalhados em [evidências da etapa 14](validation-2026-10-09.md).
