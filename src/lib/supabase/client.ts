import 'react-native-url-polyfill/auto';

import { createClient, type Session } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { ApiError } from '@/lib/api/client';

// SecureStore documents a 2048-byte ceiling per value on Android, and a Supabase
// session can exceed it. Values are split into byte-bounded chunks with a marker key.
const SECURE_STORE_MAX_BYTES = 1800;
const chunkMarker = (key: string) => `${key}.__chunks`;

function utf8Length(character: string) {
  const code = character.codePointAt(0) ?? 0;
  if (code <= 0x7f) return 1;
  if (code <= 0x7ff) return 2;
  if (code <= 0xffff) return 3;
  return 4;
}

function splitByBytes(value: string, maxBytes: number) {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const character of value) {
    const size = utf8Length(character);
    if (bytes + size > maxBytes) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += character;
    bytes += size;
  }
  if (current) parts.push(current);
  return parts;
}

async function chunkCount(key: string) {
  return Number(await SecureStore.getItemAsync(chunkMarker(key))) || 0;
}

async function deleteChunks(key: string) {
  const count = await chunkCount(key);
  if (!count) return;
  await Promise.all(
    Array.from({ length: count }, (_, index) => SecureStore.deleteItemAsync(`${key}.${index}`)),
  );
  await SecureStore.deleteItemAsync(chunkMarker(key));
}

const secureStorage = {
  async getItem(key: string) {
    const count = await chunkCount(key);
    if (!count) return SecureStore.getItemAsync(key);
    const parts: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const part = await SecureStore.getItemAsync(`${key}.${index}`);
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string) {
    const parts = splitByBytes(value, SECURE_STORE_MAX_BYTES);
    if (parts.length <= 1) {
      await deleteChunks(key);
      await SecureStore.setItemAsync(key, value);
      return;
    }
    const previousCount = await chunkCount(key);
    await Promise.all(parts.map((part, index) => SecureStore.setItemAsync(`${key}.${index}`, part)));
    await SecureStore.setItemAsync(chunkMarker(key), String(parts.length));
    await SecureStore.deleteItemAsync(key);
    // A shorter session must not leave chunks of the previous value behind.
    if (previousCount > parts.length) {
      await Promise.all(
        Array.from({ length: previousCount - parts.length }, (_, offset) =>
          SecureStore.deleteItemAsync(`${key}.${parts.length + offset}`),
        ),
      );
    }
  },
  async removeItem(key: string) {
    await SecureStore.deleteItemAsync(key);
    await deleteChunks(key);
  },
};

let client: ReturnType<typeof createClient> | null = null;

export function getSupabaseClient() {
  if (client) return client;

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) {
    throw new ApiError('A autenticação local não está configurada.', 'SUPABASE_NOT_CONFIGURED', 0);
  }

  client = createClient(url, publishableKey, {
    auth: {
      ...(Platform.OS === 'web' ? {} : { storage: secureStorage }),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return client;
}

export type AuthCredentials = { email: string; password: string };

export async function signInWithPassword(credentials: AuthCredentials) {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword(credentials);
  if (error) throw new ApiError('E-mail ou senha inválidos.', 'INVALID_CREDENTIALS', 401);
  if (!data.session) throw new ApiError('A sessão não foi iniciada.', 'SESSION_MISSING', 401);
  return data.session;
}

export async function signUpWithPassword(credentials: AuthCredentials) {
  const { data, error } = await getSupabaseClient().auth.signUp(credentials);
  if (error) {
    throw new ApiError('Não foi possível criar a conta local.', 'SIGNUP_FAILED', 400);
  }
  if (!data.session) {
    throw new ApiError(
      'A conta foi criada sem sessão. Verifique a configuração local do Auth.',
      'SIGNUP_SESSION_MISSING',
      401,
    );
  }
  return data.session;
}

export async function signOutSupabase() {
  const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' });
  if (error) throw new ApiError('Não foi possível encerrar a sessão.', 'SIGNOUT_FAILED', 0);
}

export function restoreSupabaseSession(onSession: (session: Session | null) => void) {
  let subscription: { unsubscribe: () => void } | undefined;
  let active = true;

  try {
    const supabase = getSupabaseClient();
    void supabase.auth.getSession().then(({ data }) => {
      if (active) onSession(data.session);
    }).catch(() => {
      if (active) onSession(null);
    });
    const result = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) onSession(session);
    });
    subscription = result.data.subscription;
  } catch {
    onSession(null);
  }

  return () => {
    active = false;
    subscription?.unsubscribe();
  };
}
