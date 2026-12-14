# Valores, períodos e idempotência

Dinheiro em requests e responses é string decimal: USDC até seis casas, BRL até
duas. Exemplos: `"0.000001"`, `"80"`, `"5000.00"`. Responses usam seis casas USDC e
duas BRL. Não são aceitos números JSON, sinal, notação exponencial, espaços,
precisão excedida ou valor acima de BIGINT assinado. Operações devem ser positivas;
limites podem ser zero e limites opcionais usam `null`, não um número mágico.

Internamente, USDC usa bigint em unidades atômicas, BRL bigint em centavos.
Snapshots, DTOs e auditoria convertem a unidade explicitamente; slots/heights usam
strings inteiras. `jsonObject` rejeita bigint bruto para evitar unidade implícita.
Câmbio usa string DECIMAL(20,8) convertida em racional inteiro; taxas são subtraídas
em centavos antes de arredondar USDC para baixo. Exemplo: R$ 5.000, taxas R$ 9,90
e R$ 20, câmbio R$ 5,08/USDC → `"978.366141"` USDC.

O timezone IANA da empresa determina mês, segunda-feira e dia civil. Instantes
persistidos são UTC. Janelas são semiabertas `[start,end)`: o instante final
pertence à janela seguinte. DST pode produzir dias de 23/25 horas. ONE_TIME exige
âncora individual histórica e `end: null`; trocar policy não cria uma nova âncora.
[Temporal usado para os períodos](https://github.com/js-temporal/temporal-polyfill).

Criações financeiras exigem `Idempotency-Key` de 1–200 caracteres ASCII visíveis.
O serviço normaliza payload validado (incluindo dinheiro para formato canônico)
antes de produzir SHA-256 com ordem estável de chaves. A unicidade é por empresa,
operação e chave. Resultado e efeitos de negócio são gravados na mesma transação.
Conflito unique recupera o vencedor somente depois de rollback; não continua uma
transação abortada. Autorização e titularidade são verificadas antes de retornar
o resultado. A mesma chave em outra empresa/operação tem escopo independente.

Erros de transporte usam `400 VALIDATION_ERROR`; chave ausente/inválida usa
`400 IDEMPOTENCY_KEY_REQUIRED`; conteúdo divergente usa `409 IDEMPOTENCY_CONFLICT`;
replay por outro employee usa `403 IDEMPOTENCY_ACCESS_DENIED`. O envelope é
`{"error":{"code":"VALIDATION_ERROR","message":"Invalid request payload","requestId":"uuid"}}`.
O identificador corresponde ao header X-Request-Id. SQL, stacks e secrets não são
mensagens públicas. Recusas financeiras persistidas terão contrato 422 próprio.

Exemplo de transporte validado pelos schemas em testes HTTP:

```json
{ "amount": "0.000001", "currency": "USDC" }
```

Normalização da response preserva a precisão: `"1"` retorna `"1.000000"`.
As rotas `/test-money` usadas na suite são exclusivas dos testes e não são
registradas na aplicação. Os endpoints de negócio terão esses mesmos schemas.
