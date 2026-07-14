import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  FlatList,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/contexts/ThemeContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface Person {
  row_index: number;
  nombre: string;
  whatsapp: string;
  direccion: string;
  direccion_secundaria: string | null;
  tipo_entrega: string;
}

export default function MapScreen() {
  const router = useRouter();
  const { location, tipo } = useLocalSearchParams<{ location: string; tipo: string }>();
  const { isDarkMode } = useTheme();
  
  const [loading, setLoading] = useState(true);
  const [allPersons, setAllPersons] = useState<Person[]>([]);

  const tipoColors: { [key: string]: string } = {
    'Tank': '#4A90E2',
    'Caminando': '#27AE60',
    'Pendiente': '#F39C12',
  };

  const tipoIcons: { [key: string]: string } = {
    'Tank': 'car',
    'Caminando': 'walk',
    'Pendiente': 'time',
  };

  const fetchPersons = useCallback(async () => {
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}`,
        {
          headers: { 'authorization': email },
        }
      );

      if (!response.ok) throw new Error('Error al cargar personas');

      const data: Person[] = await response.json();
      
      // Filter by tipo
      const filtered = data.filter(p => p.tipo_entrega === tipo);
      setAllPersons(filtered);
      
    } catch (error) {
      console.error('Error fetching persons:', error);
      Alert.alert('Error', 'No se pudieron cargar las personas');
    } finally {
      setLoading(false);
    }
  }, [location, tipo]);

  useEffect(() => {
    fetchPersons();
  }, [fetchPersons]);

  const openInMaps = (person: Person) => {
    const address = encodeURIComponent(person.direccion);
    
    if (Platform.OS === 'web') {
      Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${address}`);
    } else if (Platform.OS === 'ios') {
      Linking.openURL(`maps://app?q=${address}`);
    } else {
      Linking.openURL(`google.navigation:q=${address}`);
    }
  };

  const openAllInMaps = () => {
    // Open Google Maps with all addresses as waypoints
    const addresses = allPersons
      .filter(p => p.direccion && p.direccion.trim())
      .map(p => encodeURIComponent(p.direccion))
      .slice(0, 10); // Limit to 10 for URL length
    
    if (addresses.length === 0) return;
    
    const url = `https://www.google.com/maps/dir/${addresses.join('/')}`;
    Linking.openURL(url);
  };

  const dynamicStyles = {
    container: {
      backgroundColor: isDarkMode ? '#1a1a2e' : '#F5F7FA',
    },
    header: {
      backgroundColor: isDarkMode ? '#16213e' : '#fff',
      borderBottomColor: isDarkMode ? '#0f3460' : '#E1E8ED',
    },
    title: {
      color: isDarkMode ? '#fff' : '#2C3E50',
    },
    card: {
      backgroundColor: isDarkMode ? '#16213e' : '#fff',
    },
    text: {
      color: isDarkMode ? '#E1E8ED' : '#2C3E50',
    },
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <ActivityIndicator size="large" color={tipoColors[tipo] || '#4A90E2'} />
        <Text style={[styles.loadingText, dynamicStyles.text]}>Cargando...</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, dynamicStyles.container]}>
      <View style={[styles.header, dynamicStyles.header]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={isDarkMode ? '#fff' : '#2C3E50'} />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Ionicons 
            name={tipoIcons[tipo] as any} 
            size={24} 
            color={tipoColors[tipo] || '#4A90E2'} 
          />
          <Text style={[styles.title, dynamicStyles.title]}>{tipo}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: tipoColors[tipo] }]}>
          <Text style={styles.badgeText}>{allPersons.length}</Text>
        </View>
      </View>

      {/* Open all in maps button */}
      {allPersons.length > 0 && (
        <TouchableOpacity 
          style={[styles.openAllButton, { backgroundColor: tipoColors[tipo] }]}
          onPress={openAllInMaps}
        >
          <Ionicons name="navigate" size={20} color="#fff" />
          <Text style={styles.openAllButtonText}>
            Abrir todas en Google Maps
          </Text>
        </TouchableOpacity>
      )}

      <FlatList
        data={allPersons}
        keyExtractor={(item) => item.row_index.toString()}
        contentContainerStyle={styles.listContent}
        renderItem={({ item, index }) => (
          <TouchableOpacity 
            style={[styles.listCard, dynamicStyles.card]}
            onPress={() => openInMaps(item)}
          >
            <View style={[styles.listIndex, { backgroundColor: tipoColors[tipo] }]}>
              <Text style={styles.listIndexText}>{index + 1}</Text>
            </View>
            <View style={styles.listInfo}>
              <Text style={[styles.listName, dynamicStyles.text]}>{item.nombre}</Text>
              <Text style={[styles.listAddress, { color: isDarkMode ? '#95A5A6' : '#7F8C8D' }]} numberOfLines={2}>
                {item.direccion || 'Sin dirección'}
              </Text>
              {item.direccion_secundaria && (
                <Text style={[styles.listAddressSecondary, { color: isDarkMode ? '#95A5A6' : '#7F8C8D' }]} numberOfLines={1}>
                  {item.direccion_secundaria}
                </Text>
              )}
              {item.whatsapp && (
                <Text style={styles.listPhone}>{item.whatsapp}</Text>
              )}
            </View>
            <Ionicons name="navigate" size={24} color={tipoColors[tipo]} />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="location-outline" size={64} color="#BDC3C7" />
            <Text style={[styles.emptyText, dynamicStyles.text]}>
              No hay personas de tipo {tipo}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    padding: 16,
    paddingTop: 60,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  backButton: {
    padding: 8,
  },
  headerTitleContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  openAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    margin: 16,
    padding: 14,
    borderRadius: 10,
  },
  openAllButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  listContent: {
    padding: 16,
    paddingTop: 0,
  },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  listIndex: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listIndexText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  listInfo: {
    flex: 1,
    marginLeft: 12,
  },
  listName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  listAddress: {
    fontSize: 13,
  },
  listAddressSecondary: {
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 2,
  },
  listPhone: {
    fontSize: 12,
    color: '#4A90E2',
    marginTop: 4,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 16,
    marginTop: 16,
  },
});
