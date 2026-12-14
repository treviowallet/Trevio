import { trevioApi } from '@/lib/api/client';

export type CompanyRole = 'ADMIN' | 'EMPLOYEE';
export type CompanyAccessStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';

export type CompanySummary = {
  id: string;
  legalName: string;
  displayName: string;
  timezone: string;
  accessStatus: CompanyAccessStatus;
  accessVersion: number;
  createdAt: string;
  updatedAt: string;
};

export type OnboardingCompany = CompanySummary & {
  role: CompanyRole;
  registrationComplete: boolean;
};

export type CompanyList = { items: OnboardingCompany[] };

export type CreateCompany = Pick<CompanySummary, 'legalName' | 'displayName' | 'timezone'>;

export type EmployeeMetrics = {
  employeeId: string;
  name: string;
  policyStatus: string | null;
  periodType: string | null;
  employeeSpendingLimit: string | null;
  overageAllowance: string | null;
  committedSpend: string;
  spentThisPeriod: string;
  remaining: string | null;
  pendingPayments: string;
  spentThisMonth: string;
  periodStart: string | null;
  periodEnd: string | null;
};

export type TreasuryMetrics = {
  id: string;
  name: string;
  status: string;
  walletAddress: string;
  totalBalance: string | null;
  pendingPayments: string;
  availableToSpend: string | null;
  availableToAllocate: string | null;
  allocatedRemaining: string | null;
  fundingRequired: string | null;
  observation: {
    slot: string | null;
    observedAt: string | null;
    status: string;
    stale: boolean;
    usable: boolean;
  };
};

type DashboardBase = { timezone: string; asOf: string };
export type EmployeeDashboard = EmployeeMetrics & DashboardBase & { role: 'EMPLOYEE' };
export type AdminDashboard = DashboardBase & {
  role: 'ADMIN';
  totalBalance: string | null;
  pendingPayments: string;
  availableToSpend: string | null;
  availableToAllocate: string | null;
  allocatedRemaining: string | null;
  fundingRequired: string | null;
  spentThisMonth: string;
  committedSpend: string;
  employeeSpendingLimit: null;
  employees: EmployeeMetrics[];
  treasuries: TreasuryMetrics[];
};
export type CompanyDashboard = EmployeeDashboard | AdminDashboard;

export type ExpenseStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'SUBMITTING'
  | 'SUBMITTED'
  | 'CONFIRMED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'FAILED';

export type Expense = {
  id: string;
  employeeId: string;
  spendingAccountId: string;
  spendingAccountAssignmentId: string;
  treasuryId: string;
  categoryId: string;
  categoryBudgetId: string;
  amount: string;
  recipientWalletAddress: string;
  merchantName: string | null;
  description: string | null;
  status: ExpenseStatus;
  policyId: string | null;
  policyVersion: number | null;
  evaluationId: string | null;
  code: string | null;
  reason: string | null;
  pendingReason: string | null;
  reservedAt: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ExpenseOptions = {
  accounts: {
    id: string;
    name: string;
    employeeId: string;
    treasuryId: string;
    network: 'devnet' | 'mainnet';
    treasuryName: string;
  }[];
  categories: { id: string; name: string }[];
  nextAccountCursor: string | null;
  nextCategoryCursor: string | null;
};

export type CreateExpense = {
  spendingAccountId: string;
  categoryId: string;
  /** USDC amount as a decimal string, up to six fractional digits. */
  amount: string;
  recipientWalletAddress: string;
  merchantName?: string | null;
  description?: string | null;
};

export type CompanyTransaction = {
  id: string;
  resourceId: string;
  kind: 'EXPENSE_PAYMENT' | 'SANDBOX_TOPUP' | 'TREASURY_DEPOSIT';
  treasuryId: string;
  employeeId: string | null;
  categoryId: string | null;
  status: string;
  amount: string;
  direction: 'IN' | 'OUT';
  movementConfirmed: boolean;
  sourceWalletAddress: string | null;
  destinationWalletAddress: string | null;
  merchantName: string | null;
  pendingReason: string | null;
  createdAt: string;
  settledAt: string | null;
};

export type TransactionList = {
  timezone: string;
  items: CompanyTransaction[];
  nextCursor: string | null;
};

export async function getCompanyList(accessToken: string) {
  return trevioApi.request<CompanyList>('/onboarding/companies', { accessToken });
}

export async function createCompany(accessToken: string, payload: CreateCompany) {
  return trevioApi.request<CompanySummary>('/companies', {
    method: 'POST',
    accessToken,
    body: payload,
  });
}

export async function getCompanyDashboard(accessToken: string) {
  return trevioApi.request<CompanyDashboard>('/dashboard', { accessToken });
}

export async function getExpenseOptions(accessToken: string) {
  return trevioApi.request<ExpenseOptions>('/expenses/options', { accessToken });
}

export async function createExpense(
  accessToken: string,
  payload: CreateExpense,
  idempotencyKey: string,
) {
  // A declined expense is still a created resource: the API answers 422 with the
  // same body shape as 202, so both statuses are part of the success contract.
  return trevioApi.request<Expense>('/expenses', {
    method: 'POST',
    accessToken,
    idempotencyKey,
    acceptStatuses: [202, 422],
    body: payload,
  });
}

export async function getExpense(accessToken: string, id: string) {
  return trevioApi.request<Expense>(`/expenses/${encodeURIComponent(id)}`, { accessToken });
}

export async function getCompanyTransactions(accessToken: string, limit = 50) {
  const query = new URLSearchParams({ limit: String(limit) });
  return trevioApi.request<TransactionList>(`/transactions?${query.toString()}`, { accessToken });
}
