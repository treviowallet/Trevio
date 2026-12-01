import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

/**
 * Short interface sounds. All are original to Trevio (synthesized in-house,
 * no third-party license), so they can ship anywhere.
 *
 * - refreshDone: "drift" — short, quiet tonal glide (C→G) with a faint breath, 0.28s.
 * - moneyIn: "chime" — quick rising C-major arpeggio (C5 G5 C6 E6), clean bells,
 *   the last note rings; 0.62s. Plays whenever money is added or received.
 *
 * A source can be `null` to disable a sound without touching call sites.
 */
const SOURCES = {
  refreshDone: require('@/assets/sounds/refresh-drift.wav') as number | null,
  moneyIn: require('@/assets/sounds/money-chime.wav') as number | null,
};

export type UiSound = keyof typeof SOURCES;

const VOLUME = 0.6;
const players = new Map<UiSound, AudioPlayer>();
let audioModeSet = false;

async function ensureAudioMode() {
  if (audioModeSet) return;
  audioModeSet = true;
  // UI sounds respect the silent switch and never stop the user's music.
  await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(
    () => {},
  );
}

export function playUiSound(name: UiSound) {
  const source = SOURCES[name];
  if (source == null) return;

  void ensureAudioMode().then(() => {
    let player = players.get(name);
    if (!player) {
      player = createAudioPlayer(source);
      player.volume = VOLUME;
      players.set(name, player);
    }
    const p = player;
    void p.seekTo(0).then(() => p.play());
  });
}
