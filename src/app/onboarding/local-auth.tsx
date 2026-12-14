import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button, screenGutter, spacing, StepLayout, Text, TextField } from '@/design-system';
import { signInWithPassword, signUpWithPassword } from '@/lib/supabase/client';
import { useSession } from '@/stores/session';

export default function LocalAuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const signIn = useSession((state) => state.signIn);

  const submit = async (createAccount: boolean) => {
    if (pending) return;
    setPending(true);
    try {
      const credentials = { email: email.trim().toLowerCase(), password };
      const session = createAccount
        ? await signUpWithPassword(credentials)
        : await signInWithPassword(credentials);
      const userEmail = session.user.email ?? credentials.email;
      const name = String(session.user.user_metadata?.full_name ?? userEmail.split('@')[0] ?? '');
      signIn({ id: session.user.id, email: userEmail, name, username: userEmail }, session.access_token);
    } catch (error) {
      Alert.alert('Não foi possível entrar', error instanceof Error ? error.message : 'Tente novamente.');
    } finally {
      setPending(false);
    }
  };

  return (
    <StepLayout
      title="Acesso local Trevio"
      subtitle={
        <Text variant="body" color="textTertiary">
          Crie uma conta descartável no Supabase local ou entre com uma conta existente.
        </Text>
      }
    >
      <View style={styles.fields}>
        <TextField
          value={email}
          onChangeText={setEmail}
          placeholder="E-mail"
          accessibilityLabel="E-mail"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="emailAddress"
        />
        <TextField
          value={password}
          onChangeText={setPassword}
          placeholder="Senha (mínimo 6 caracteres)"
          accessibilityLabel="Senha"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
        />
      </View>
      <View style={styles.actions}>
        <Button title="Entrar" loading={pending} disabled={!email || !password} onPress={() => void submit(false)} />
        <Button
          title="Criar conta local"
          variant="secondary"
          loading={pending}
          disabled={!email || password.length < 6}
          onPress={() => void submit(true)}
        />
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.sm },
  actions: { gap: spacing.xs, marginTop: spacing.lg, paddingHorizontal: screenGutter },
});
