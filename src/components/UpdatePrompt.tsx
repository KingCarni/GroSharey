import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { Alert, Platform } from 'react-native';

export function UpdatePrompt() {
  const { isUpdatePending } = Updates.useUpdates();

  const offered = useRef(false);

  useEffect(() => {
    if (__DEV__ || Platform.OS === 'web' || !Updates.isEnabled || offered.current) return;

    let mounted = true;
    async function offerUpdate() {
      try {
        const available = isUpdatePending || (await Updates.checkForUpdateAsync()).isAvailable;
        if (!mounted || !available || offered.current) return;
        offered.current = true;

        Alert.alert('GroSharey update available', 'Install the update and reopen GroSharey now?', [
          { text: 'Later', style: 'cancel' },
          { text: 'Update now', onPress: () => void installUpdate(isUpdatePending) },
        ]);
      } catch (error) {
        console.warn('Could not check for a GroSharey update', error);
      }
    }

    void offerUpdate();
    return () => { mounted = false; };
  }, [isUpdatePending]);

  return null;
}

async function installUpdate(alreadyDownloaded: boolean) {
  try {
    if (!alreadyDownloaded) {
      const result = await Updates.fetchUpdateAsync();
      if (!result.isNew) {
        Alert.alert('Update unavailable', 'Please try again the next time you open GroSharey.');
        return;
      }
    }
    await Updates.reloadAsync();
  } catch {
    Alert.alert('Could not install the update', 'Check your connection and try again the next time you open GroSharey.');
  }
}
