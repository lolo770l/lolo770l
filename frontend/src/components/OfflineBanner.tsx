import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';

import { flushQueue, getPendingCount } from '@/src/utils/offline';

/**
 * Thin status bar shown at the top when the device is offline or when there are
 * pending changes waiting to sync. It also drives the automatic flush: whenever
 * connectivity returns, queued edits are pushed to the backend.
 */
export default function OfflineBanner() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [justSynced, setJustSynced] = useState(false);
  const wasOffline = useRef(false);

  const refreshPending = async () => setPending(await getPendingCount());

  useEffect(() => {
    let mounted = true;

    const handleState = async (isOnline: boolean) => {
      if (!mounted) return;
      setOnline(isOnline);
      if (isOnline && wasOffline.current) {
        const flushed = await flushQueue();
        if (flushed > 0 && mounted) {
          setJustSynced(true);
          setTimeout(() => mounted && setJustSynced(false), 2500);
        }
      } else if (isOnline) {
        await flushQueue();
      }
      wasOffline.current = !isOnline;
      await refreshPending();
    };

    const unsubscribe = NetInfo.addEventListener((state) => {
      const isOnline = state.isConnected !== false && state.isInternetReachable !== false;
      handleState(isOnline);
    });

    // Initial check + periodic pending refresh (queue changes from other screens)
    (async () => {
      const state = await NetInfo.fetch();
      const isOnline = state.isConnected !== false && state.isInternetReachable !== false;
      wasOffline.current = !isOnline;
      await handleState(isOnline);
    })();

    const interval = setInterval(refreshPending, 4000);

    return () => {
      mounted = false;
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  if (online && pending === 0 && !justSynced) return null;

  let bg = '#E67E22';
  let icon: any = 'cloud-offline-outline';
  let message = 'Sin conexión — los cambios se guardan y se subirán solos';

  if (online && justSynced) {
    bg = '#27AE60';
    icon = 'cloud-done-outline';
    message = 'Cambios sincronizados';
  } else if (online && pending > 0) {
    bg = '#2980B9';
    icon = 'sync-outline';
    message = `Sincronizando ${pending} cambio${pending > 1 ? 's' : ''}...`;
  } else if (!online && pending > 0) {
    message = `Sin conexión — ${pending} cambio${pending > 1 ? 's' : ''} pendiente${pending > 1 ? 's' : ''}`;
  }

  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={16} color="#fff" />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === 'ios' ? 6 : 6,
  },
  text: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
});
