# Cron, Vault e pg_net

`sql/worker-cron.sql` é um template operacional separado das migrations. Foi
revisado com placeholders; não foi instalado em nenhum Supabase nem ativado.
O PostgreSQL local de integração não tem essas extensões. Execute somente em
projeto identificado, como administrador, depois de preparar a URL e o Vault.

1. Habilite pg_cron/pg_net no alvo explícito. Cadastre WORKER_SECRET no Vault
   com nome `trevio_worker_secret`, igual ao secret server-side da API. Use a
   interface segura; não cole o valor num SQL versionado ou evidência pública.
2. Substitua REPLACE_API_HOST por um host HTTPS fixo da API. A rota interna
   permanece `/internal/workers/payments/run`. O template rejeita URL incompleta,
   HTTP, query string e path diferente. Usuários de negócio não escolhem a URL.
3. Revise o SQL e execute. O job `trevio-payments` é criado/atualizado **inativo**.
   O secret não é interpolado no texto salvo do job: Vault é consultado a cada
   chamada, permitindo rotação coordenada. Corpo `{}` não aceita dados financeiros.
4. Antes de ativar, valide worker secret, TLS/runtime, signers, saldo/provas e
   acesso do Supabase à API (inclusive proteção de deploy). Faça uma rodada HTTP
   autorizada, confira 200/report e ausência de transferência duplicada.
5. Ative explicitamente com cron.alter_job conforme comentário do template.

Defaults alinhados: schedule 15 segundos, worker 20 segundos, timeout HTTP
40.000 ms, maxDuration Vercel 60 segundos e lease 60.000 ms. Chamadas sobrepostas
são esperadas; leases/fences no banco mantêm uma operação lógica. Cron.schedule
aceita intervalos em segundos e pg_net envia após commit; uma execução SQL do Cron
com sucesso significa enfileiramento, não HTTP 200 nem liquidação.
[Cron](https://supabase.com/docs/guides/cron/quickstart),
[pg_net](https://supabase.com/docs/guides/database/extensions/pg_net).

Monitore `cron.job` e `cron.job_run_details`, depois `net._http_response` por
status_code/timed_out/error_msg. Correlacione com o requestId/report da API e a
idade dos PaymentJobs/outboxes. 401 indica secret/configuração; timeout não
comprova falha onchain. Configure alerta se não houver rodadas, se a fila envelhecer
ou se houver INTERVENTION. Respostas pg_net têm retenção padrão de seis horas;
copie evidências sanitizadas antes de expirarem.
[Retenção e diagnóstico](https://supabase.com/docs/guides/database/extensions/pg_net).

Mantenha Vault, net e cron fora da Data API. O texto da requisição enfileirada pode
conter Authorization; operadores não devem exportar headers/fila/Vault plaintext.
Confira privilégios dessas extensões no alvo antes de ativar. Use somente metadata
dos jobs nas evidências. [Vault](https://supabase.com/docs/guides/database/vault).

Revisão do template: URL constante validada, literal escapado via format(%L),
secret validado antes da instalação e resolvido no runtime, corpo vazio, timeout
explícito, job inativo no mesmo commit e monitoração sem headers. A instalação
real permanece pré-requisito operacional. Pausar Cron usa active=false; não
remove filas, tentativas, assinaturas, reservas ou paidAt.
