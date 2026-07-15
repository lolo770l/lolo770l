import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Dimensions,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/contexts/ThemeContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;
const { height: SCREEN_HEIGHT } = Dimensions.get('window');

interface Person {
  row_index: number;
  nombre: string;
  whatsapp: string;
  direccion: string;
  direccion_secundaria: string | null;
  tipo_entrega: string;
  referencia: string;
  observaciones: string;
}

interface GeocodedPerson extends Person {
  lat: number;
  lng: number;
}

export default function MapScreen() {
  const router = useRouter();
  const { location, tipo } = useLocalSearchParams<{ location: string; tipo: string }>();
  const { isDarkMode } = useTheme();
  const webViewRef = useRef<WebView>(null);
  
  const [loading, setLoading] = useState(true);
  const [geocoding, setGeocoding] = useState(false);
  const [allPersons, setAllPersons] = useState<Person[]>([]);
  const [geocodedPersons, setGeocodedPersons] = useState<GeocodedPerson[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<GeocodedPerson | null>(null);
  const [mapHtml, setMapHtml] = useState('');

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
      
      // Geocode addresses
      await geocodeAddresses(filtered);
      
    } catch (error) {
      console.error('Error fetching persons:', error);
      Alert.alert('Error', 'No se pudieron cargar las personas');
      setLoading(false);
    }
  }, [location, tipo]);

  const geocodeAddresses = async (persons: Person[]) => {
    setGeocoding(true);
    const geocoded: GeocodedPerson[] = [];
    
    for (const person of persons) {
      if (!person.direccion || !person.direccion.trim()) continue;
      
      try {
        const address = encodeURIComponent(person.direccion);
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${address}&limit=1`,
          {
            headers: { 'User-Agent': 'MitzvaTankApp/1.0' },
          }
        );
        
        const data = await response.json();
        
        if (data && data.length > 0) {
          geocoded.push({
            ...person,
            lat: parseFloat(data[0].lat),
            lng: parseFloat(data[0].lon),
          });
        }
        
        // Delay for rate limiting
        await new Promise(resolve => setTimeout(resolve, 300));
      } catch (error) {
        console.error(`Error geocoding ${person.nombre}:`, error);
      }
    }
    
    setGeocodedPersons(geocoded);
    generateMapHtml(geocoded);
    setGeocoding(false);
    setLoading(false);
  };

  const generateMapHtml = (persons: GeocodedPerson[]) => {
    if (persons.length === 0) {
      setMapHtml('');
      return;
    }

    // Calculate center
    const lats = persons.map(p => p.lat);
    const lngs = persons.map(p => p.lng);
    const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const centerLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    
    const markerColor = tipoColors[tipo] || '#4A90E2';
    
    // Generate markers JSON
    const markersJson = JSON.stringify(persons.map(p => ({
      lat: p.lat,
      lng: p.lng,
      nombre: p.nombre,
      direccion: p.direccion,
      whatsapp: p.whatsapp,
      row_index: p.row_index,
    })));

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, #map { width: 100%; height: 100%; }
    .custom-marker {
      background-color: ${markerColor};
      border: 3px solid white;
      border-radius: 50%;
      box-shadow: 0 2px 5px rgba(0,0,0,0.3);
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const markers = ${markersJson};
    
    const map = L.map('map', {
      zoomControl: true,
      attributionControl: false
    }).setView([${centerLat}, ${centerLng}], 14);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);
    
    const customIcon = L.divIcon({
      className: 'custom-marker',
      iconSize: [20, 20],
      iconAnchor: [10, 10]
    });
    
    markers.forEach((m, index) => {
      const marker = L.marker([m.lat, m.lng], { icon: customIcon }).addTo(map);
      marker.on('click', () => {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'markerClick',
          data: m
        }));
      });
    });
    
    // Fit bounds if multiple markers
    if (markers.length > 1) {
      const bounds = L.latLngBounds(markers.map(m => [m.lat, m.lng]));
      map.fitBounds(bounds, { padding: [30, 30] });
    }
  </script>
</body>
</html>`;
    
    setMapHtml(html);
  };

  useEffect(() => {
    fetchPersons();
  }, [fetchPersons]);

  const handleWebViewMessage = (event: any) => {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message.type === 'markerClick') {
        const person = geocodedPersons.find(p => p.row_index === message.data.row_index);
        if (person) {
          setSelectedPerson(person);
        }
      }
    } catch (error) {
      console.error('Error parsing webview message:', error);
    }
  };

  const openNavigation = () => {
    if (!selectedPerson) return;
    
    const address = encodeURIComponent(selectedPerson.direccion);
    if (Platform.OS === 'web') {
      Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${address}`);
    } else if (Platform.OS === 'ios') {
      Linking.openURL(`maps://app?q=${address}`);
    } else {
      Linking.openURL(`google.navigation:q=${address}`);
    }
  };

  const openWhatsApp = () => {
    if (!selectedPerson || !selectedPerson.whatsapp) return;
    
    const phone = selectedPerson.whatsapp.replace(/\D/g, '');
    Linking.openURL(`https://wa.me/${phone}`);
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
    infoPanel: {
      backgroundColor: isDarkMode ? '#16213e' : '#fff',
    },
    text: {
      color: isDarkMode ? '#E1E8ED' : '#2C3E50',
    },
    subtext: {
      color: isDarkMode ? '#95A5A6' : '#7F8C8D',
    },
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <ActivityIndicator size="large" color={tipoColors[tipo] || '#4A90E2'} />
        <Text style={[styles.loadingText, dynamicStyles.text]}>
          {geocoding ? 'Ubicando direcciones...' : 'Cargando...'}
        </Text>
        {geocoding && (
          <Text style={[styles.loadingSubtext, dynamicStyles.subtext]}>
            {geocodedPersons.length} de {allPersons.length}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, dynamicStyles.container]}>
      {/* Header */}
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
          <Text style={styles.badgeText}>{geocodedPersons.length}</Text>
        </View>
      </View>

      {/* Map */}
      {mapHtml ? (
        <WebView
          ref={webViewRef}
          style={styles.map}
          source={{ html: mapHtml }}
          onMessage={handleWebViewMessage}
          javaScriptEnabled={true}
          scrollEnabled={true}
        />
      ) : (
        <View style={[styles.map, styles.centered]}>
          <Ionicons name="map-outline" size={64} color="#BDC3C7" />
          <Text style={[styles.emptyText, dynamicStyles.text]}>
            No hay ubicaciones para mostrar
          </Text>
        </View>
      )}

      {/* Info Panel */}
      {selectedPerson && (
        <View style={[styles.infoPanel, dynamicStyles.infoPanel]}>
          <View style={styles.infoPanelHeader}>
            <View style={styles.infoPanelDrag} />
          </View>
          
          <Text style={[styles.infoAddress, dynamicStyles.subtext]} numberOfLines={2}>
            {selectedPerson.direccion}
          </Text>
          
          <View style={styles.infoNameRow}>
            <Ionicons name="person-outline" size={20} color={tipoColors[tipo]} />
            <Text style={[styles.infoName, { color: tipoColors[tipo] }]}>
              {selectedPerson.nombre}
            </Text>
          </View>
          
          <Text style={[styles.infoIndex, dynamicStyles.subtext]}>
            {selectedPerson.row_index}
          </Text>

          {/* Action buttons */}
          <View style={styles.actionButtons}>
            <TouchableOpacity style={styles.actionBtn} onPress={() => setSelectedPerson(null)}>
              <Ionicons name="trash-outline" size={22} color="#7F8C8D" />
            </TouchableOpacity>
            
            {selectedPerson.whatsapp && (
              <TouchableOpacity style={styles.actionBtn} onPress={openWhatsApp}>
                <Ionicons name="logo-whatsapp" size={22} color="#25D366" />
              </TouchableOpacity>
            )}
            
            <TouchableOpacity style={styles.actionBtn} onPress={openNavigation}>
              <Ionicons name="location" size={22} color="#E74C3C" />
            </TouchableOpacity>
            
            <TouchableOpacity 
              style={styles.actionBtn}
              onPress={() => router.push(`/person-detail?location=${encodeURIComponent(location)}&person=${encodeURIComponent(JSON.stringify(selectedPerson))}`)}
            >
              <Ionicons name="create-outline" size={22} color="#4A90E2" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.actionBtn} onPress={openNavigation}>
              <Ionicons name="car" size={22} color="#2C3E50" />
            </TouchableOpacity>
          </View>
        </View>
      )}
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
    padding: 12,
    paddingTop: 50,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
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
    fontSize: 18,
    fontWeight: 'bold',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
  map: {
    flex: 1,
    marginTop: 90,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  loadingSubtext: {
    marginTop: 8,
    fontSize: 14,
  },
  emptyText: {
    marginTop: 16,
    fontSize: 16,
  },
  infoPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    paddingBottom: 24,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 10,
  },
  infoPanelHeader: {
    alignItems: 'center',
    marginBottom: 12,
  },
  infoPanelDrag: {
    width: 40,
    height: 4,
    backgroundColor: '#BDC3C7',
    borderRadius: 2,
  },
  infoAddress: {
    fontSize: 14,
    marginBottom: 8,
  },
  infoNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  infoName: {
    fontSize: 16,
    fontWeight: '600',
  },
  infoIndex: {
    fontSize: 13,
    marginBottom: 16,
  },
  actionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: '#E1E8ED',
    paddingTop: 12,
  },
  actionBtn: {
    padding: 10,
  },
});
