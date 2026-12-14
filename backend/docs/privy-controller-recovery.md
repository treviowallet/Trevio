# Recuperação do controlador e substituição de autoridade

Atualizado em 03/11/2026. Prova isolada da tarefa 2.3, apenas Devnet.

## O que já está disponível

`npm run wallet:verify-controller` consulta a Privy sem assinar nem alterar recursos.
Confere a wallet pelo ID e pela referência externa estável, o quorum do proprietário,
o vínculo `custom_auth` com o UUID Supabase e a ausência de delegação. Não usa a
chave privada de autorização; usa as credenciais do app somente nas consultas.

A referência contém identificadores, sem senha, JWT, seed ou chave privada.
Fica em `backend/.secrets/privy-proof-controller.json`, ignorado pelo Git.
Ela ajuda a detectar mudança; não é backup da chave nem permissão de acesso.
As permissões POSIX solicitadas ao escrever o arquivo não substituem ACLs no Windows.

Na pasta `backend`, com a carteira de prova sem signers:

```powershell
npm run wallet:verify-controller -- --wallet WALLET_ID_PUBLICO --mode record
npm run wallet:verify-controller -- --wallet WALLET_ID_PUBLICO --mode check
```

`record` cria uma única referência com escrita exclusiva. Se ela existir, o comando
falha em vez de substituí-la. `check` exige a referência previamente registrada e
falha se qualquer identificador mudar, se aparecer delegação ou se o provedor
não confirmar identidade/controle. Nunca use um novo `record` para esconder uma
divergência. Não compartilhe o arquivo completo no chat.

Na carteira atual do Jonathan, o desenvolvedor já executou os dois comandos:
identidade vinculada, controlador inalterado, delegação `NONE`, pagamentos desativados.
Isso é uma referência anterior à recuperação, não prova de que uma senha foi recuperada.

## A. Recuperar login mantendo a identidade

Esta parte envolve o próprio titular; não há ação administrativa sobre a wallet.

1. Antes do teste, mantenha a delegação removida e registre/confira a referência.
2. Saia da conta Trevio. Acesse `/forgot-password` no produto e solicite o link para
   o email da mesma conta. Não crie outro usuário e não altere UUID no banco.
3. Abra o email, conclua `/reset-password` e entre novamente na mesma conta.
   A URL de produção é `https://www.trevio.site`; o teste local usa a origem
   cadastrada no Supabase. Não copie o token do link para chat/logs.
4. Na prova local Privy, confirme o vínculo e use **Atualizar estado**. Deve aparecer
   o mesmo Wallet ID/endereço, sem delegação. Não use **Preparar carteira** para
   contornar uma carteira ausente após recuperar o acesso.
5. Execute novamente `--mode check`. O esperado é:

   ```json
   {
     "controllerUnchanged": true,
     "identityLinkVerified": true,
     "delegation": "NONE",
     "paymentsEnabled": false
   }
   ```

6. Só considere recuperação demonstrada quando login recuperado, painel e verificação
   corresponderem. Uma consulta CLI isolada não comprova posse da sessão do titular.

Se o email não chegar, investigue Supabase/Brevo; não auto-confirme o usuário.
Se o UUID, DID, quorum ou endereço divergirem, mantenha a automação removida e
investigue. Não replique fixtures nem vincule a wallet de outra identidade.

## B. Perda ou comprometimento da chave do servidor

1. Interrompa o uso da chave comprometida. Na operação financeira futura, suspenda
   a empresa e bloqueie assinaturas/envios antes de manutenção; a prova isolada
   atual não está ligada aos workers e não movimenta fundos.
2. O proprietário entra com a própria identidade e remove a delegação antiga.
   A remoção no provedor e a prova offline com a chave antiga devem confirmar a
   recusa. Não confunda falha de App Secret ou RPC com revogação.
3. Só depois da remoção, gere/cadastre outro quorum de autorização na Privy e
   atualize as credenciais privadas no ambiente seguro do backend. Não exponha
   chave no frontend. Não substitua o proprietário pelo quorum do servidor.
4. O proprietário concede consentimento novo com policy restrita. Verifique a
   assinatura com a chave nova e a recusa da antiga, sem transmissão.
5. Registre apenas IDs públicos e resultados. Se encontrar signer inesperado,
   não remova permissões de terceiros automaticamente.

Não execute essa rotação agora: a chave de teste não foi declarada comprometida.
O painel de prova atual pressupõe um único signer configurado; a operação de
rotação integrada por Treasury continua nas tarefas 5.x.

## C. Substituir o administrador/controlador

Este procedimento exige autorização do proprietário atual. Papel ADMIN, App Secret
ou assinatura do signer delegado não autorizam transferência de propriedade.

1. Confirme as identidades do administrador atual e do substituto na mesma empresa
   aprovada. Ambos devem ter conta confirmada; não basta informar um DID livre.
2. Bloqueie automação e remova signers antigos antes da transferência. Preserve
   reservas e reconciliação de tentativas já existentes na operação futura.
3. Registre wallet/endereço e controlador anteriores. O endereço deve permanecer
   o mesmo; não movimente fundos para trocar o controlador.
4. Com o proprietário atual autenticado, solicite uma atualização de ownership
   autorizada por ele na Privy. A API permite atualizar `owner`/`owner_id`; não
   execute PATCH somente com o App Secret ou com a chave delegada do servidor.
5. Consulte a mesma wallet e seu novo quorum, verificando vínculo do novo usuário,
   endereço preservado e ausência da delegação anterior. Atualize o registro de
   controlador de forma auditada somente depois da confirmação remota.
6. Uma resposta perdida exige consultar o proprietário atual antes de repetir.
   Não use a referência antiga para reverter automaticamente uma troca concluída.
7. O novo proprietário concede a nova delegação, se desejar. Depois, valide a
   autoridade nova e a recusa da antiga antes de retomar novas operações.

**Disponibilidade:** a transferência autenticada e seu registro por Treasury ainda
precisam da integração 5.x. Não existe botão de substituição no painel de prova
atual. A referência externa desta prova é ligada ao UUID original e não deve ser
reescrita após uma troca de identidade. A carteira definitiva será vinculada à
Treasury; não reutilizar essa suposição da prova como modelo de produção.

## D. Proprietário perdeu todos os meios de autenticação

Primeiro recupere a mesma identidade por mecanismos oficiais de Supabase/Privy.
Sem essa recuperação ou outra autoridade de proprietário previamente configurada,
o backend não tem permissão para assumir a carteira. Não há recuperação universal
por App Secret nem promessa de recuperação pelo suporte. Mantenha a automação
bloqueada, preserve histórico e encaminhe o caso ao provedor sem compartilhar segredos.

## Evidências e conclusão

Concluídos: criação controlada, consentimento restrito, assinatura offline,
recusa de atualização do proprietário pelo signer e revogação real.
Código disponível: comparação read-only antes/depois de recuperar a identidade.
Pendente: executar a recuperação do login e validar os critérios restantes de
controle/substituição; a tarefa 2.3 permanece aberta, sem simular aceite humano.

Referências: [proprietários e signers](https://docs.privy.io/controls/authorization-keys/owners/overview),
[atualização de wallet](https://docs.privy.io/api-reference/wallets/update).
