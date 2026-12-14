import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Button, colors, screenGutter, spacing, Text, TextField } from '@/design-system';
import {
  createCompany,
  createExpense,
  getCompanyTransactions,
  getCompanyDashboard,
  getCompanyList,
  getExpense,
  getExpenseOptions,
  type CompanyDashboard,
  type CompanySummary,
} from '@/features/company/api';
import { expenseStatusLabel, isTerminalExpenseStatus } from '@/features/company/status';
import { useSession } from '@/stores/session';

const companyKey = ['company', 'onboarding'];
const dashboardKey = ['company', 'dashboard'];

export default function CompanyScreen() {
  const token = useSession((state) => state.accessToken);
  const queryClient = useQueryClient();
  const [companyName, setCompanyName] = useState('');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [recipient, setRecipient] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [expenseId, setExpenseId] = useState<string | null>(null);
  // One idempotency key per identical payload: a retry after a lost response reuses
  // it, while editing any field starts a new operation instead of a 409 conflict.
  const [attempt, setAttempt] = useState<{ fingerprint: string; key: string } | null>(null);
  const handledTerminalRef = useRef<string | null>(null);
  const companies = useQuery({
    queryKey: [...companyKey, token],
    queryFn: () => getCompanyList(token!),
    enabled: Boolean(token),
    retry: false,
  });
  const activeCompany = companies.data?.items[0];
  const dashboard = useQuery({
    queryKey: [...dashboardKey, token],
    queryFn: () => getCompanyDashboard(token!),
    enabled: Boolean(token && activeCompany?.accessStatus === 'APPROVED'),
    retry: false,
  });
  const approved = Boolean(token && activeCompany?.accessStatus === 'APPROVED');
  const options = useQuery({ queryKey: ['company', 'expense-options', token], queryFn: () => getExpenseOptions(token!), enabled: approved, retry: false });
  const transactions = useQuery({ queryKey: ['company', 'transactions', token], queryFn: () => getCompanyTransactions(token!), enabled: approved, retry: false });
  const expense = useQuery({
    queryKey: ['company', 'expense', token, expenseId],
    queryFn: () => getExpense(token!, expenseId!),
    enabled: Boolean(token && expenseId),
    refetchInterval: (query) => {
      // Stop hammering a failing request; the explicit refresh button stays available.
      if (query.state.error) return false;
      const status = query.state.data?.status;
      return status && isTerminalExpenseStatus(status) ? false : 2500;
    },
    retry: false,
  });
  const terminalExpense = expense.data && isTerminalExpenseStatus(expense.data.status)
    ? expense.data
    : null;
  useEffect(() => {
    if (!terminalExpense) return;
    const marker = `${terminalExpense.id}:${terminalExpense.status}`;
    if (handledTerminalRef.current === marker) return;
    handledTerminalRef.current = marker;
    // A terminal decision changes balances and history, so refresh both views.
    void queryClient.invalidateQueries({ queryKey: ['company', 'dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['company', 'transactions'] });
  }, [queryClient, terminalExpense]);
  const create = useMutation({
    mutationFn: () =>
      createCompany(token!, {
        legalName: companyName.trim(),
        displayName: companyName.trim(),
        timezone: 'America/Sao_Paulo',
      }),
    onSuccess: () => {
      setCompanyName('');
      void queryClient.invalidateQueries({ queryKey: companyKey });
    },
    onError: (error) => Alert.alert('Não foi possível criar a empresa', error.message),
  });
  const submitExpense = useMutation({
    mutationFn: (key: string) => {
      if (!token || !accountId || !categoryId) throw new Error('Escolha uma conta e uma categoria.');
      return createExpense(token, {
        spendingAccountId: accountId,
        categoryId,
        amount: amount.trim(),
        recipientWalletAddress: recipient.trim(),
        merchantName: merchant.trim() || null,
      }, key);
    },
    onSuccess: (created) => {
      setExpenseId(created.id);
      setAttempt(null);
      void queryClient.invalidateQueries({ queryKey: ['company', 'transactions'] });
    },
    onError: (error) => Alert.alert('Solicitação não enviada', error.message),
  });

  const refresh = () => {
    void companies.refetch();
    void dashboard.refetch();
    void options.refetch();
    void transactions.refetch();
    void expense.refetch();
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text variant="title2" accessibilityRole="header">Área da empresa</Text>
      <Text variant="body" color="textTertiary">
        A API local controla aprovação, políticas, saldo e despesas.
      </Text>

      {!token ? (
        <Panel title="Sessão local necessária">
          <Text variant="body" color="textTertiary">Saia da conta demonstrativa e entre pelo acesso Supabase local.</Text>
        </Panel>
      ) : companies.isPending ? (
        <Panel title="Carregando empresa"><Text variant="body">Consultando a API local…</Text></Panel>
      ) : companies.isError ? (
        <Panel title="API local indisponível">
          <Text variant="body" color="textTertiary">{companies.error.message}</Text>
          <Button title="Tentar novamente" variant="secondary" onPress={refresh} />
        </Panel>
      ) : !activeCompany ? (
        <Panel title="Comece pelo workspace">
          <Text variant="body" color="textTertiary">Crie uma empresa de desenvolvimento para abrir o dashboard corporativo.</Text>
          <TextField
            value={companyName}
            onChangeText={setCompanyName}
            placeholder="Nome da empresa"
            accessibilityLabel="Nome da empresa"
            autoCapitalize="words"
          />
          <Button
            title="Criar empresa local"
            loading={create.isPending}
            disabled={!companyName.trim()}
            onPress={() => create.mutate()}
          />
        </Panel>
      ) : activeCompany.accessStatus !== 'APPROVED' ? (
        <Panel title={activeCompany.displayName}>
          <StatusText company={activeCompany} />
          <Text variant="body" color="textTertiary">
            A empresa precisa ser aprovada pelo operador local antes de acessar dados financeiros.
          </Text>
          <Button title="Atualizar acesso" variant="secondary" onPress={refresh} />
        </Panel>
      ) : dashboard.isPending ? (
        <Panel title={activeCompany.displayName}><Text variant="body">Carregando dados corporativos…</Text></Panel>
      ) : dashboard.isError ? (
        <Panel title={activeCompany.displayName}>
          <Text variant="body" color="textTertiary">{dashboard.error.message}</Text>
          <Button title="Atualizar dashboard" variant="secondary" onPress={refresh} />
        </Panel>
      ) : (
        <>
          <DashboardPanel company={activeCompany} dashboard={dashboard.data} onRefresh={refresh} />
          <Panel title="Solicitar uma despesa">
            {options.isPending ? (
              <Text variant="body">Carregando contas e categorias…</Text>
            ) : options.isError ? (
              <Text variant="body" color="textTertiary">{options.error.message}</Text>
            ) : !options.data?.accounts.length || !options.data.categories.length ? (
              <Text variant="body" color="textTertiary">A API não oferece contas e categorias para esta empresa. Vincule uma tesouraria e configure a política no backend local para habilitar solicitações.</Text>
            ) : (
              <>
                <Text variant="label">Conta de gastos</Text>
                {options.data.accounts.map((account) => <Button key={account.id} title={`${account.name}${accountId === account.id ? ' • selecionada' : ''}`} variant="secondary" onPress={() => setAccountId(account.id)} />)}
                <Text variant="label">Categoria</Text>
                {options.data.categories.map((category) => <Button key={category.id} title={`${category.name}${categoryId === category.id ? ' • selecionada' : ''}`} variant="secondary" onPress={() => setCategoryId(category.id)} />)}
                <TextField value={amount} onChangeText={setAmount} placeholder="Valor em USDC (ex.: 12.50)" accessibilityLabel="Valor em USDC" keyboardType="decimal-pad" />
                <TextField value={recipient} onChangeText={setRecipient} placeholder="Carteira Solana de destino" accessibilityLabel="Carteira Solana de destino" autoCapitalize="none" />
                <TextField value={merchant} onChangeText={setMerchant} placeholder="Estabelecimento (opcional)" accessibilityLabel="Estabelecimento" />
                {submitExpense.isError ? <Text variant="body" color="textTertiary">{submitExpense.error.message}</Text> : null}
                <Button
                  title="Enviar solicitação"
                  loading={submitExpense.isPending}
                  disabled={!accountId || !categoryId || !amount.trim() || !recipient.trim()}
                  onPress={() => {
                    const fingerprint = expenseFingerprint({
                      accountId,
                      categoryId,
                      amount,
                      recipient,
                      merchant,
                    });
                    const key = attempt?.fingerprint === fingerprint
                      ? attempt.key
                      : `mobile-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                    setAttempt({ fingerprint, key });
                    submitExpense.mutate(key);
                  }}
                />
              </>
            )}
          </Panel>
          {expenseId ? <Panel title="Acompanhamento da despesa">
            {expense.isError ? <Text variant="body" color="textTertiary">Não foi possível confirmar o estado. Atualize a consulta; a solicitação não será reenviada.</Text> : <Text variant="body">{expense.data ? `Estado: ${expenseStatusLabel(expense.data.status)}${expense.data.reason ? ` · ${expense.data.reason}` : ''}` : 'Consultando o estado no backend…'}</Text>}
            <Button title="Atualizar estado" variant="secondary" onPress={() => void expense.refetch()} />
          </Panel> : null}
          <Panel title="Atividade da empresa">
            {transactions.isPending ? <Text variant="body">Carregando movimentações…</Text> : transactions.isError ? <Text variant="body" color="textTertiary">{transactions.error.message}</Text> : transactions.data.items.length ? transactions.data.items.map((item) => <View key={item.id} style={styles.row}><Text variant="body">{item.merchantName ?? item.kind}</Text><Text variant="caption" color="textTertiary">{expenseStatusLabel(item.status)} · {item.amount} USDC</Text></View>) : <Text variant="body" color="textTertiary">Ainda não há movimentações. Nenhum dado demonstrativo é inventado.</Text>}
            <Button title="Atualizar atividade" variant="secondary" onPress={() => void transactions.refetch()} />
          </Panel>
        </>
      )}
    </ScrollView>
  );
}

function expenseFingerprint(input: {
  accountId: string;
  categoryId: string;
  amount: string;
  recipient: string;
  merchant: string;
}) {
  return JSON.stringify([
    input.accountId,
    input.categoryId,
    input.amount.trim(),
    input.recipient.trim(),
    input.merchant.trim(),
  ]);
}


function StatusText({ company }: { company: CompanySummary }) {
  const label = {
    PENDING: 'Aguardando aprovação local',
    APPROVED: 'Aprovada',
    REJECTED: 'Recusada',
    SUSPENDED: 'Suspensa',
  }[company.accessStatus];
  return <Text variant="label">Acesso: {label}</Text>;
}

function DashboardPanel({
  company,
  dashboard,
  onRefresh,
}: {
  company: CompanySummary;
  dashboard: CompanyDashboard;
  onRefresh: () => void;
}) {
  const balance = dashboard.role === 'ADMIN' ? dashboard.availableToSpend : dashboard.remaining;
  const label = dashboard.role === 'ADMIN' ? 'Disponível na tesouraria' : 'Restante da política';
  return (
    <Panel title={company.displayName}>
      <StatusText company={company} />
      <View style={styles.metric}>
        <Text variant="caption" color="textTertiary">{label}</Text>
        <Text variant="title2">{balance === null ? 'Não confirmado' : `${balance} USDC`}</Text>
      </View>
      {dashboard.role === 'ADMIN' && dashboard.treasuries.length > 0 ? (
        dashboard.treasuries.map((treasury) => (
          <View key={treasury.id} style={styles.row}>
            <Text variant="body">{treasury.name}</Text>
            <Text variant="caption" color="textTertiary">
              {treasury.observation.usable && !treasury.observation.stale ? 'Saldo atualizado' : 'Saldo não confirmado'}
            </Text>
          </View>
        ))
      ) : (
        <Text variant="body" color="textTertiary">Nenhuma tesouraria operacional está vinculada.</Text>
      )}
      <Button title="Atualizar dashboard" variant="secondary" onPress={onRefresh} />
    </Panel>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text variant="title3">{title}</Text>
      <View style={styles.panelContent}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: spacing.lg, paddingBottom: spacing.xl, paddingHorizontal: screenGutter, gap: spacing.md },
  panel: { padding: spacing.md, borderRadius: 20, backgroundColor: colors.surface, gap: spacing.md },
  panelContent: { gap: spacing.sm },
  metric: { paddingVertical: spacing.sm, gap: spacing.xxs },
  row: { paddingVertical: spacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
