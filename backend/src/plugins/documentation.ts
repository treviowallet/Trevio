import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { createJsonSchemaTransform } from "@fastify/type-provider-zod";
import type { FastifyInstance } from "fastify";

const summaries: Record<string, string> = {
  "POST /onboarding/privy/identity":
    "Verificar vínculo Supabase e Privy sem habilitar pagamentos (desenvolvimento)",
  "POST /onboarding/privy/wallet": "Preparar carteira e policy restrita de prova (desenvolvimento)",
  "GET /health": "Verificar se a API está respondendo",
  "POST /auth/signup": "Cadastrar identidade por email e senha",
  "POST /auth/login": "Obter sessão por email e senha",
  "POST /auth/refresh": "Renovar sessão com refresh token",
  "POST /companies": "Criar empresa e tornar o usuário ADMIN",
  "GET /company": "Consultar a empresa selecionada",
  "PATCH /company": "Editar empresa",
  "POST /treasuries": "Criar Treasury com provisionamento pendente",
  "GET /treasuries": "Listar Treasuries",
  "GET /treasuries/:id": "Consultar Treasury",
  "PATCH /treasuries/:id": "Editar Treasury",
  "POST /categories": "Criar categoria",
  "GET /categories": "Listar categorias",
  "GET /categories/:id": "Consultar categoria",
  "PATCH /categories/:id": "Editar ou desativar categoria",
  "POST /category-budgets": "Criar budget para categoria e Treasury",
  "GET /category-budgets": "Listar budgets",
  "GET /category-budgets/:id": "Consultar budget e consumo",
  "PATCH /category-budgets/:id": "Editar budget",
  "POST /policies": "Criar política de gastos",
  "GET /policies": "Listar políticas",
  "GET /policies/:id": "Consultar política",
  "PATCH /policies/:id": "Editar política e incrementar versão",
  "POST /employees": "Criar funcionário, conta de gastos e convite",
  "GET /employees": "Listar funcionários",
  "GET /employees/:id": "Consultar funcionário",
  "PATCH /employees/:id": "Editar funcionário",
  "GET /spending-accounts": "Listar contas de gastos autorizadas",
  "PATCH /spending-accounts/:id": "Editar conta de gastos",
  "POST /employees/:id/invitations": "Criar ou renovar convite",
  "POST /invitations/accept": "Aceitar convite com email verificado",
  "POST /expenses": "Solicitar despesa com avaliação e reserva",
  "GET /expenses": "Listar despesas autorizadas",
  "GET /expenses/options": "Consultar contas próprias e nomes de categorias para solicitar gasto",
  "GET /expenses/:id": "Consultar despesa e acompanhar estado",
  "POST /topup-quotes": "Cotar financiamento USDC por Pix sandbox",
  "POST /topup-orders": "Criar pedido Pix exclusivamente simulado",
  "GET /topup-orders/:id": "Acompanhar pagamento sandbox e entrega Devnet",
  "GET /dashboard": "Consultar métricas autorizadas de saldo e gastos",
  "GET /transactions": "Listar operações financeiras autorizadas",
  "GET /transactions/export": "Exportar transações autorizadas em CSV",
  "GET /transactions/:id": "Consultar operação e histórico de tentativas",
  "GET /treasuries/:id/activity": "Consultar atividade autorizada do Treasury",
  "POST /sandbox/topup-orders/:id/events": "Simular confirmação de Pix sandbox",
  "POST /internal/workers/payments/run": "Executar rodada do worker e outbox",
};

const tags: Record<string, string> = {
  onboarding: "Empresa",
  health: "Health",
  auth: "Auth",
  companies: "Empresa",
  company: "Empresa",
  treasuries: "Treasuries",
  categories: "Categorias",
  "category-budgets": "Budgets",
  policies: "Políticas",
  employees: "Funcionários",
  "spending-accounts": "Contas de gastos",
  invitations: "Convites",
  expenses: "Despesas",
  "topup-quotes": "Topups sandbox",
  "topup-orders": "Topups sandbox",
  sandbox: "Topups sandbox",
  dashboard: "Dashboard",
  transactions: "Transações",
  internal: "Worker interno",
};

// UUIDs ilustrativos: substitua pelos IDs retornados pela sua API.
const treasuryId = "11111111-1111-4111-8111-111111111111";
const categoryId = "22222222-2222-4222-8222-222222222222";
const policyId = "33333333-3333-4333-8333-333333333333";
const examples: Record<string, Record<string, unknown>> = {
  "POST /auth/signup": { email: "admin@example.com", password: "SUA_SENHA_DE_TESTE" },
  "POST /auth/login": { email: "admin@example.com", password: "SUA_SENHA_DE_TESTE" },
  "POST /auth/refresh": { refresh_token: "SEU_REFRESH_TOKEN_ATUAL" },
  "POST /companies": {
    legalName: "Empresa de desenvolvimento",
    displayName: "Trevio Dev",
    timezone: "America/Sao_Paulo",
  },
  "PATCH /company": { displayName: "Trevio Dev" },
  "POST /treasuries": { name: "Operating account" },
  "PATCH /treasuries/:id": { name: "Operating account" },
  "POST /categories": { name: "Viagens", description: "Despesas de viagem" },
  "PATCH /categories/:id": { name: "Viagens" },
  "POST /category-budgets": { treasuryId, categoryId, monthlyLimit: null },
  "PATCH /category-budgets/:id": { monthlyLimit: null },
  "POST /policies": {
    name: "Policy Dev",
    periodType: "MONTHLY",
    periodLimit: "100.000000",
    overageAllowance: "10.000000",
    singleTransactionLimit: "50.000000",
    dailyLimit: "80.000000",
    allowedCategoryIds: [categoryId],
  },
  "PATCH /policies/:id": { name: "Policy Dev" },
  "POST /employees": {
    name: "Funcionário Dev",
    email: "funcionario@example.com",
    department: "Operações",
    treasuryId,
    policyId,
  },
  "PATCH /employees/:id": { name: "Funcionário Dev" },
  "PATCH /spending-accounts/:id": { name: "Conta Dev" },
  "POST /expenses": {
    spendingAccountId: "44444444-4444-4444-8444-444444444444",
    categoryId,
    amount: "10.000000",
    recipientWalletAddress: "11111111111111111111111111111111",
    merchantName: "Fornecedor Dev",
    description: "Teste de despesa",
  },
  "POST /topup-quotes": { treasuryId, fiatAmount: "5000.00" },
  "POST /topup-orders": { quoteId: "55555555-5555-4555-8555-555555555555" },
  "POST /sandbox/topup-orders/:id/events": {
    eventId: "sandbox-event-example",
    type: "PAYMENT_CONFIRMED",
    fiatAmount: "5000.00",
  },
  "POST /internal/workers/payments/run": {},
};

const errorSchema = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message", "requestId"],
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        requestId: { type: "string", format: "uuid" },
      },
    },
  },
};

export function registerDocumentation(app: FastifyInstance): void {
  const transform = createJsonSchemaTransform({});
  app.register(swagger, {
    openapi: {
      openapi: "3.0.3",
      info: {
        title: "Trevio Backend",
        version: "1.0.0",
        description:
          "API em desenvolvimento. Comece por GET /health → Try it out → Execute. " +
          "Para rotas protegidas, clique em Authorize e cole apenas o access_token de uma sessão Supabase " +
          "do mesmo projeto (sem o prefixo Bearer). Em development/test, use POST /auth/signup, " +
          "confirme o email quando exigido e use POST /auth/login para obter a sessão. " +
          "POST /auth/refresh renova os tokens; atualize manualmente Authorize. As rotas Auth não existem em produção. " +
          "Crie a empresa em POST /companies com email confirmado e acompanhe GET /onboarding/companies. " +
          "Novas empresas aguardam aprovação privada da plataforma; Membership ADMIN não libera operações. " +
          "Depois da aprovação use o ID retornado em X-Company-Id nas demais rotas. " +
          "Os exemplos têm IDs e wallet ilustrativos: substitua pelos valores reais. Valores USDC são strings decimais. " +
          "Provisionamento e sincronização finalized em Solana Devnet estão ativos no worker. " +
          "Gastos exigem USDC real e saldo conciliado. Pix é SANDBOX com entrega real na Devnet. Dashboard e transações respeitam empresa e titularidade; saldos incluem procedência e disponibilidade pode ser null quando inconclusiva.",
      },
      servers: [{ url: "/", description: "API que serve esta documentação" }],
      tags: [...new Set(Object.values(tags))].map((name) => ({ name })),
      components: {
        securitySchemes: {
          supabaseBearer: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
            description: "access_token de uma sessão Supabase; não use a publishable key.",
          },
          workerBearer: {
            type: "http",
            scheme: "bearer",
            description: "WORKER_SECRET. Esta rota não aceita JWT de usuário.",
          },
        },
      },
    },
    transform: (document) => {
      const result = transform(document);
      if (!result.schema || result.schema.hide) return result;
      const schema = result.schema;
      const method = Array.isArray(document.route.method)
        ? document.route.method[0]
        : document.route.method;
      const key = `${method} ${document.url}`;
      const sessionRoute = document.url.startsWith("/auth/");
      const publicRoute = document.url === "/health" || sessionRoute;
      const worker = document.url.startsWith("/internal/");
      const identityOnly =
        key === "POST /companies" ||
        key === "POST /invitations/accept" ||
        key === "GET /onboarding/companies";
      const member =
        key === "GET /company" ||
        key === "GET /spending-accounts" ||
        document.url.startsWith("/expenses") ||
        document.url.startsWith("/transactions") ||
        key === "GET /dashboard" ||
        key === "GET /treasuries/:id/activity";
      schema.tags = [
        document.url.endsWith("/invitations")
          ? "Convites"
          : (tags[document.url.split("/")[1]] ?? "API"),
      ];
      schema.summary = summaries[key];
      schema.security = publicRoute
        ? []
        : worker
          ? [{ workerBearer: [] }]
          : [{ supabaseBearer: [] }];
      schema.description = sessionRoute
        ? "Disponível somente em development/test, sem Bearer ou seleção de empresa. Resposta Cache-Control: no-store. Não cria vínculos de negócio."
        : publicRoute
          ? "Público. Verifica o processo HTTP; não testa banco, Auth ou RPC."
          : worker
            ? "Processa filas de todas as empresas, incluindo outbox de convites e reconciliação Solana Devnet. Use WORKER_SECRET."
            : identityOnly
              ? "Exige sessão Supabase válida. Não exige seleção prévia de empresa."
              : member
                ? "Exige Membership ativa. EMPLOYEE consulta somente os próprios dados."
                : "Exige Membership ADMIN ativa na empresa selecionada.";
      if (key === "POST /employees")
        schema.description += " Informe exatamente um dos campos policyId ou policy.";
      if (key === "GET /onboarding/companies")
        schema.description +=
          " Lista somente vínculos ativos da própria identidade, inclusive empresas pendentes, sem dados financeiros.";
      if (key === "POST /expenses")
        schema.description +=
          " 202 significa aprovação e reserva, ainda sem confirmação de pagamento. 422 devolve a despesa recusada com code/reason. Treasury sem reconciliação pode retornar 409. Substitua a wallet ilustrativa pela wallet de destino.";
      if (key === "POST /treasuries")
        schema.description += " A criação retorna PROVISIONING; não representa saldo disponível.";
      if (key === "POST /auth/signup")
        schema.description +=
          " Aceita somente email/senha; redirect fixado pelo servidor. session null requer confirmação de email. 200 preserva o comportamento seguro do provedor e não garante uma nova identidade.";
      if (key === "POST /auth/refresh")
        schema.description +=
          " Envie o refresh_token atual. Guarde os tokens retornados e atualize manualmente Authorize.";
      const headers: Record<string, unknown> = {};
      if (!publicRoute && !worker && !identityOnly)
        headers["X-Company-Id"] = {
          type: "string",
          format: "uuid",
          description:
            "ID da empresa. Obrigatório com mais de uma Membership ativa; opcional quando existe somente uma.",
        };
      const idempotent = ["POST /treasuries", "POST /expenses", "POST /topup-orders"].includes(key);
      if (idempotent)
        headers["Idempotency-Key"] = {
          type: "string",
          minLength: 1,
          maxLength: 200,
          pattern: "^[\\x21-\\x7E]+$",
          description:
            "Chave nova por operação. Reutilize a mesma chave e corpo somente para repetir a operação original.",
        };
      if (Object.keys(headers).length)
        schema.headers = {
          type: "object",
          properties: headers,
          ...(idempotent ? { required: ["Idempotency-Key"] } : {}),
        };
      if (schema.body && examples[key])
        schema.body = { ...(schema.body as Record<string, unknown>), example: examples[key] };
      schema.response = {
        ...(schema.response as Record<string, unknown>),
        default: { ...errorSchema, description: "Erro padronizado com código e requestId." },
      };
      if (sessionRoute) {
        schema.response = {
          ...(schema.response as Record<string, unknown>),
          ...Object.fromEntries(
            [400, 401, 403, 429, 502, 504].map((status) => [
              status,
              { ...errorSchema, description: "Erro Auth sanitizado com código e requestId." },
            ]),
          ),
        };
      }
      if (key === "GET /transactions/export")
        schema.response = {
          ...(schema.response as Record<string, unknown>),
          200: {
            description: "CSV UTF-8. Máximo 10.000 linhas; excesso retorna 413.",
            content: { "text/csv": { schema: { type: "string" } } },
          },
        };
      return result;
    },
  });
  app.register(swaggerUi, {
    routePrefix: "/docs",
    theme: { title: "Trevio — API" },
    uiConfig: {
      docExpansion: "list",
      deepLinking: true,
      filter: true,
      displayRequestDuration: true,
      persistAuthorization: false,
    },
    // Override Helmet's CSP only for docs; keep local HTTP assets on HTTP.
    staticCSP: {
      "default-src": ["'self'"],
      "base-uri": ["'self'"],
      "connect-src": ["'self'"],
      "frame-ancestors": ["'none'"],
      "img-src": ["'self'", "data:"],
      "object-src": ["'none'"],
      "script-src": ["'self'"],
      "style-src": ["'self'", "'unsafe-inline'"],
    },
  });
}
