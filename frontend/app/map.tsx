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
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/contexts/ThemeContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface GeocodedPerson {
  row_index: number;
  nombre: string;
  direccion: string;
  whatsapp: string;
  tipo_entrega: string;
  lat: number;
  lng: number;
}

export default function MapScreen() {
  const router = useRouter();
  const { location, tipo } = useLocalSearchParams<{ location: string; tipo: string }>();
  const { isDarkMode } = useTheme();
  const webViewRef = useRef<WebView>(null);
  
  const [loading, setLoading] = useState(true);
  const [persons, setPersons] = useState<GeocodedPerson[]>([]);
  const [totalPersons, setTotalPersons] = useState(0);
  const [pendingGeocode, setPendingGeocode] = useState(0);
  const [selectedPerson, setSelectedPerson] = useState<GeocodedPerson | null>(null);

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

  const fetchCoordinates = useCallback(async () => {
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}/coordinates?tipo=${encodeURIComponent(tipo)}`,
        {
          headers: { 'authorization': email },
        }
      );

      if (!response.ok) throw new Error('Error al cargar coordenadas');

      const data = await response.json();
      setPersons(data.persons || []);
      setTotalPersons(data.total || 0);
      setPendingGeocode(data.pending || 0);
      setLoading(false);
      
      // If there are pending geocodes, fetch again after a delay
      if (data.pending > 0) {
        setTimeout(() => fetchCoordinates(), 15000); // Retry in 15 seconds
      }
      
    } catch (error) {
      console.error('Error fetching coordinates:', error);
      Alert.alert('Error', 'No se pudieron cargar las ubicaciones');
      setLoading(false);
    }
  }, [location, tipo]);

  useEffect(() => {
    fetchCoordinates();
  }, [fetchCoordinates]);

  // On web the map is an <iframe>, so listen for marker clicks via postMessage
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = (event: any) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'markerClick') {
          const person = persons.find(p => p.row_index === message.data.row_index);
          if (person) setSelectedPerson(person);
        }
      } catch (e) {
        // ignore non-JSON messages
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [persons]);

  const generateMapHtml = () => {
    if (persons.length === 0) return '';
    
    const markerColor = tipoColors[tipo] || '#4A90E2';
    
    // Calculate center
    const lats = persons.map(p => p.lat);
    const lngs = persons.map(p => p.lng);
    const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const centerLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    
    const markersJson = JSON.stringify(persons.map((p, idx) => ({
      lat: p.lat,
      lng: p.lng,
      nombre: p.nombre,
      direccion: p.direccion,
      whatsapp: p.whatsapp || '',
      row_index: p.row_index,
      index: idx + 1,
    })));

    return `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, #map { width: 100%; height: 100%; }
    .marker-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      background: ${markerColor};
      border: 3px solid white;
      border-radius: 50%;
      color: white;
      font-weight: bold;
      font-size: 13px;
      box-shadow: 0 3px 8px rgba(0,0,0,0.4);
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const markers = ${markersJson};
    const centerLat = ${centerLat};
    const centerLng = ${centerLng};
    
    const map = L.map('map', {
      zoomControl: true,
      attributionControl: false
    }).setView([centerLat, centerLng], 13);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);
    
    const bounds = [];
    
    markers.forEach((m) => {
      const icon = L.divIcon({
        className: '',
        html: '<div class="marker-icon">' + m.index + '</div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      });
      
      const marker = L.marker([m.lat, m.lng], { icon: icon }).addTo(map);
      bounds.push([m.lat, m.lng]);
      
      marker.on('click', () => {
        const payload = JSON.stringify({ type: 'markerClick', data: m });
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(payload);
        } else if (window.parent) {
          window.parent.postMessage(payload, '*');
        }
      });
    });
    
    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [40, 40] });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    }
  </script>
</body>
</html>`;
  };

  const handleWebViewMessage = (event: any) => {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message.type === 'markerClick') {
        const person = persons.find(p => p.row_index === message.data.row_index);
        if (person) {
          setSelectedPerson(person);
        }
      }
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  };

  const openNavigation = () => {
    if (!selectedPerson) return;
    const address = encodeURIComponent(selectedPerson.direccion);
    
    if (Platform.OS === 'ios') {
      Linking.openURL(`maps://app?q=${address}`);
    } else {
      Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${address}`);
    }
  };

  const openWhatsApp = () => {
    if (!selectedPerson?.whatsapp) return;
    const phone = selectedPerson.whatsapp.replace(/\D/g, '');
    Linking.openURL(`https://wa.me/${phone}`);
  };

  const goToPersonDetail = () => {
    if (!selectedPerson) return;
    router.push(`/person-detail?location=${encodeURIComponent(location)}&person=${encodeURIComponent(JSON.stringify(selectedPerson))}`);
  };

  const dynamicStyles = {
    container: { backgroundColor: isDarkMode ? '#1a1a2e' : '#F5F7FA' },
    header: { backgroundColor: isDarkMode ? 'rgba(22,33,62,0.95)' : 'rgba(255,255,255,0.95)', borderBottomColor: isDarkMode ? '#0f3460' : '#E1E8ED' },
    title: { color: isDarkMode ? '#fff' : '#2C3E50' },
    infoPanel: { backgroundColor: isDarkMode ? '#16213e' : '#fff' },
    text: { color: isDarkMode ? '#E1E8ED' : '#2C3E50' },
    subtext: { color: isDarkMode ? '#95A5A6' : '#7F8C8D' },
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <ActivityIndicator size="large" color={tipoColors[tipo] || '#4A90E2'} />
        <Text style={[styles.loadingText, dynamicStyles.text]}>Cargando mapa...</Text>
      </View>
    );
  }

  const mapHtml = generateMapHtml();

  return (
    <View style={[styles.container, dynamicStyles.container]}>
      {/* Header */}
      <View style={[styles.header, dynamicStyles.header]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={isDarkMode ? '#fff' : '#2C3E50'} />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Ionicons name={tipoIcons[tipo] as any} size={24} color={tipoColors[tipo]} />
          <Text style={[styles.title, dynamicStyles.title]}>{tipo}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: tipoColors[tipo] }]}>
          <Text style={styles.badgeText}>{persons.length}/{totalPersons}</Text>
        </View>
      </View>

      {/* Pending indicator */}
      {pendingGeocode > 0 && (
        <View style={styles.pendingBanner}>
          <ActivityIndicator size="small" color="#fff" />
          <Text style={styles.pendingText}>
            Ubicando {pendingGeocode} direcciones más...
          </Text>
        </View>
      )}

      {/* Map */}
      {mapHtml ? (
        Platform.OS === 'web' ? (
          <View style={[styles.map, pendingGeocode > 0 && { marginTop: 120 }]}>
            {React.createElement('iframe', {
              srcDoc: mapHtml,
              style: { border: 'none', width: '100%', height: '100%', flexGrow: 1 },
              title: 'map',
            })}
          </View>
        ) : (
          <WebView
            ref={webViewRef}
            style={[styles.map, pendingGeocode > 0 && { marginTop: 120 }]}
            source={{ html: mapHtml }}
            onMessage={handleWebViewMessage}
            javaScriptEnabled={true}
            domStorageEnabled={true}
          />
        )
      ) : (
        <View style={[styles.map, styles.centered]}>
          <Ionicons name="map-outline" size={64} color="#BDC3C7" />
          <Text style={[styles.emptyText, dynamicStyles.text]}>
            {totalPersons > 0 
              ? 'No se pudieron ubicar las direcciones' 
              : `No hay personas de tipo ${tipo}`
            }
          </Text>
          {totalPersons > 0 && (
            <TouchableOpacity style={styles.retryButton} onPress={fetchCoordinates}>
              <Text style={styles.retryText}>Reintentar</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Info Panel */}
      {selectedPerson && (
        <View style={[styles.infoPanel, dynamicStyles.infoPanel]}>
          <View style={styles.infoPanelDrag} />
          
          <Text style={[styles.infoAddress, dynamicStyles.subtext]} numberOfLines={2}>
            {selectedPerson.direccion}
          </Text>
          
          <View style={styles.infoNameRow}>
            <Ionicons name="person-outline" size={20} color={tipoColors[tipo]} />
            <Text style={[styles.infoName, { color: tipoColors[tipo] }]}>{selectedPerson.nombre}</Text>
          </View>
          
          <Text style={[styles.infoIndex, dynamicStyles.subtext]}>#{selectedPerson.row_index}</Text>

          <View style={styles.actionButtons}>
            <TouchableOpacity style={styles.actionBtn} onPress={() => setSelectedPerson(null)}>
              <Ionicons name="close-circle-outline" size={28} color="#95A5A6" />
            </TouchableOpacity>
            
            {selectedPerson.whatsapp && (
              <TouchableOpacity style={styles.actionBtn} onPress={openWhatsApp}>
                <Ionicons name="logo-whatsapp" size={28} color="#25D366" />
              </TouchableOpacity>
            )}
            
            <TouchableOpacity style={styles.actionBtn} onPress={openNavigation}>
              <Ionicons name="navigate" size={28} color="#E74C3C" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.actionBtn} onPress={goToPersonDetail}>
              <Ionicons name="create-outline" size={28} color="#4A90E2" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.actionBtn} onPress={openNavigation}>
              <Ionicons name="car" size={28} color="#2C3E50" />
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { justifyContent: 'center', alignItems: 'center' },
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
  backButton: { padding: 8 },
  headerTitleContainer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 8 },
  title: { fontSize: 18, fontWeight: 'bold' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  badgeText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  pendingBanner: {
    position: 'absolute',
    top: 85,
    left: 0,
    right: 0,
    backgroundColor: '#F39C12',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    gap: 8,
    zIndex: 99,
  },
  pendingText: { color: '#fff', fontSize: 13 },
  map: { flex: 1, marginTop: 85 },
  loadingText: { marginTop: 16, fontSize: 16 },
  emptyText: { marginTop: 16, fontSize: 16, textAlign: 'center', paddingHorizontal: 20 },
  retryButton: {
    marginTop: 16,
    backgroundColor: '#4A90E2',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryText: { color: '#fff', fontWeight: '600' },
  infoPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    paddingBottom: 30,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 10,
  },
  infoPanelDrag: { width: 40, height: 4, backgroundColor: '#BDC3C7', borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  infoAddress: { fontSize: 14, marginBottom: 8 },
  infoNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  infoName: { fontSize: 17, fontWeight: '600' },
  infoIndex: { fontSize: 13, marginBottom: 16 },
  actionButtons: { flexDirection: 'row', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: '#E1E8ED', paddingTop: 14 },
  actionBtn: { padding: 10 },
});
