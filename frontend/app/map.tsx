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
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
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
  const [showMap, setShowMap] = useState(true);
  const [mapUrl, setMapUrl] = useState('');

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
      
      // Generate map URL with all addresses
      generateMapUrl(filtered);
      
    } catch (error) {
      console.error('Error fetching persons:', error);
      Alert.alert('Error', 'No se pudieron cargar las personas');
    } finally {
      setLoading(false);
    }
  }, [location, tipo]);

  const generateMapUrl = (persons: Person[]) => {
    const addresses = persons
      .filter(p => p.direccion && p.direccion.trim())
      .map(p => encodeURIComponent(p.direccion))
      .slice(0, 10);
    
    if (addresses.length === 0) {
      setMapUrl('');
      return;
    }

    // Create Google Maps embed URL with markers
    const baseUrl = 'https://www.google.com/maps/embed/v1/directions';
    const apiKey = 'AIzaSyBFw0Qbyq9zTFTd-tUY6dZWTgaQzuU17R8'; // Public embed API key
    
    if (addresses.length === 1) {
      // Single location - use place mode
      setMapUrl(`https://www.google.com/maps/embed/v1/place?key=${apiKey}&q=${addresses[0]}`);
    } else {
      // Multiple locations - use directions
      const origin = addresses[0];
      const destination = addresses[addresses.length - 1];
      const waypoints = addresses.slice(1, -1).join('|');
      
      let url = `${baseUrl}?key=${apiKey}&origin=${origin}&destination=${destination}`;
      if (waypoints) {
        url += `&waypoints=${waypoints}`;
      }
      setMapUrl(url);
    }
  };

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
    const addresses = allPersons
      .filter(p => p.direccion && p.direccion.trim())
      .map(p => encodeURIComponent(p.direccion))
      .slice(0, 10);
    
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

      {/* Mini Map Section */}
      {mapUrl && showMap && (
        <View style={styles.mapContainer}>
          <View style={styles.mapHeader}>
            <Text style={[styles.mapTitle, dynamicStyles.text]}>
              <Ionicons name="map" size={16} color={tipoColors[tipo]} /> Mapa
            </Text>
            <TouchableOpacity onPress={() => setShowMap(false)}>
              <Ionicons name="close" size={20} color="#7F8C8D" />
            </TouchableOpacity>
          </View>
          <WebView
            style={styles.webView}
            source={{ uri: mapUrl }}
            scrollEnabled={false}
            javaScriptEnabled={true}
          />
          <TouchableOpacity 
            style={[styles.expandMapButton, { backgroundColor: tipoColors[tipo] }]}
            onPress={openAllInMaps}
          >
            <Ionicons name="expand" size={16} color="#fff" />
            <Text style={styles.expandMapText}>Abrir en Google Maps</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Toggle map button if hidden */}
      {!showMap && mapUrl && (
        <TouchableOpacity 
          style={[styles.showMapButton, { backgroundColor: tipoColors[tipo] }]}
          onPress={() => setShowMap(true)}
        >
          <Ionicons name="map" size={20} color="#fff" />
          <Text style={styles.showMapText}>Mostrar Mapa</Text>
        </TouchableOpacity>
      )}

      {/* Person List */}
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
  mapContainer: {
    height: 220,
    margin: 16,
    marginBottom: 8,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  mapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E1E8ED',
  },
  mapTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  webView: {
    flex: 1,
  },
  expandMapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 10,
  },
  expandMapText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  showMapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    margin: 16,
    marginBottom: 8,
    padding: 12,
    borderRadius: 10,
  },
  showMapText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    padding: 16,
    paddingTop: 8,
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
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 16,
    marginTop: 16,
  },
});
