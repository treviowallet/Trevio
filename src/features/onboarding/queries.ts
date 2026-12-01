import { useMutation, useQuery } from '@tanstack/react-query';

import { useDebouncedValue } from '@/hooks/useDebouncedValue';

import {
  checkUsernameAvailability,
  createAccount,
  generateRecoveryPhrase,
  sendVerificationCode,
  verifyEmailCode,
  type CreateAccountInput,
} from './api';
import { isValidUsername } from './validation';

export function useSendVerificationCode() {
  return useMutation({ mutationFn: (email: string) => sendVerificationCode(email) });
}

export function useVerifyEmailCode() {
  return useMutation({
    mutationFn: ({ email, code }: { email: string; code: string }) => verifyEmailCode(email, code),
  });
}

/** Generated once per sign-up session and never refetched or cached to disk. */
export function useRecoveryPhrase() {
  return useQuery({
    queryKey: ['recovery-phrase'],
    queryFn: generateRecoveryPhrase,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
}

export function useCreateAccount() {
  return useMutation({ mutationFn: (input: CreateAccountInput) => createAccount(input) });
}

/** Debounced availability check; idle until the username is syntactically valid. */
export function useUsernameAvailability(username: string) {
  const debounced = useDebouncedValue(username, 350);
  const enabled = isValidUsername(debounced);

  const query = useQuery({
    queryKey: ['username-availability', debounced],
    queryFn: () => checkUsernameAvailability(debounced),
    enabled,
    staleTime: 60_000,
  });

  // While the user is still typing, the result belongs to an older value.
  const settled = debounced === username && enabled && !query.isFetching;

  return {
    isChecking: enabled && (query.isFetching || debounced !== username),
    isAvailable: settled && query.data === true,
    isTaken: settled && query.data === false,
  };
}
