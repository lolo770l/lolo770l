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
  const [allPersons, setAllPersons] = useState<Person[]>([]);
  const [geocodedPersons, setGeocodedPersons] = useState<GeocodedPerson[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const [geocodingProgress, setGeocodingProgress] = useState(0);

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
      if (filtered.length > 0) {
        await geocodeAddresses(filtered);
      } else {
        setLoading(false);
      }
      
    } catch (error) {
      console.error('Error fetching persons:', error);
      Alert.alert('Error', 'No se pudieron cargar las personas');
      setLoading(false);
    }
  }, [location, tipo]);

  const geocodeAddresses = async (persons: Person[]) => {
    const geocoded: GeocodedPerson[] = [];
    
    for (let i = 0; i < persons.length; i++) {
      const person = persons[i];
      setGeocodingProgress(Math.round(((i + 1) / persons.length) * 100));
      
      if (!person.direccion || !person.direccion.trim()) continue;
      
      try {
        const address = encodeURIComponent(person.direccion + ', Argentina');
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${address}&limit=1`,
          {
            headers: { 
              'User-Agent': 'MitzvaTankApp/1.0',
              'Accept-Language': 'es'
            },
          }
        );
        
        if (response.ok) {
          const data = await response.json();
          if (data && data.length > 0) {
            geocoded.push({
              ...person,
              lat: parseFloat(data[0].lat),
              lng: parseFloat(data[0].lon),
            });
          }
        }
        
        // Delay to respect rate limits (1 request per second for Nominatim)
        await new Promise(resolve => setTimeout(resolve, 1100));
        
      } catch (error) {
        console.error(`Error geocoding ${person.nombre}:`, error);
      }
    }
    
    setGeocodedPersons(geocoded);
    setLoading(false);
  };

  useEffect(() => {
    fetchPersons();
  }, [fetchPersons]);

  const generateMapHtml = () => {
    if (geocodedPersons.length === 0) return '';
    
    const markerColor = tipoColors[tipo] || '#4A90E2';
    
    // Calculate center
    const lats = geocodedPersons.map(p => p.lat);
    const lngs = geocodedPersons.map(p => p.lng);
    const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const centerLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    
    const markersJson = JSON.stringify(geocodedPersons.map((p, idx) => ({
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
    .custom-marker {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      background: ${markerColor};
      border: 3px solid white;
      border-radius: 50%;
      color: white;
      font-weight: bold;
      font-size: 12px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.3);
    }
    .leaflet-popup-content {
      margin: 10px;
    }
    .popup-content h3 {
      margin: 0 0 5px 0;
      color: ${markerColor};
      font-size: 14px;
    }
    .popup-content p {
      margin: 0;
      font-size: 12px;
      color: #666;
    }
    .popup-content .tap-text {
      margin-top: 8px;
      font-size: 11px;
      color: #4A90E2;
      font-style: italic;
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
    }).setView([centerLat, centerLng], 14);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);
    
    const bounds = [];
    
    markers.forEach((m) => {
      const icon = L.divIcon({
        className: '',
        html: '<div class="custom-marker">' + m.index + '</div>',
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        popupAnchor: [0, -15]
      });
      
      const marker = L.marker([m.lat, m.lng], { icon: icon }).addTo(map);
      bounds.push([m.lat, m.lng]);
      
      // Popup
      marker.bindPopup(
        '<div class="popup-content">' +
        '<h3>' + m.nombre + '</h3>' +
        '<p>' + m.direccion + '</p>' +
        '<p class="tap-text">Toca para ver más</p>' +
        '</div>'
      );
      
      marker.on('click', () => {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'markerClick',
          data: m
        }));
      });
    });
    
    // Fit all markers
    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [30, 30] });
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
        const person = allPersons.find(p => p.row_index === message.data.row_index);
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
    header: { backgroundColor: isDarkMode ? '#16213e' : '#fff', borderBottomColor: isDarkMode ? '#0f3460' : '#E1E8ED' },
    title: { color: isDarkMode ? '#fff' : '#2C3E50' },
    infoPanel: { backgroundColor: isDarkMode ? '#16213e' : '#fff' },
    text: { color: isDarkMode ? '#E1E8ED' : '#2C3E50' },
    subtext: { color: isDarkMode ? '#95A5A6' : '#7F8C8D' },
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <ActivityIndicator size="large" color={tipoColors[tipo] || '#4A90E2'} />
        <Text style={[styles.loadingText, dynamicStyles.text]}>
          {geocodingProgress > 0 ? `Ubicando direcciones... ${geocodingProgress}%` : 'Cargando...'}
        </Text>
        {allPersons.length > 0 && (
          <Text style={[styles.loadingSubtext, dynamicStyles.subtext]}>
            {geocodedPersons.length} de {allPersons.length} ubicadas
          </Text>
        )}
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
          <Text style={styles.badgeText}>{geocodedPersons.length}/{allPersons.length}</Text>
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
          domStorageEnabled={true}
        />
      ) : (
        <View style={[styles.map, styles.centered]}>
          <Ionicons name="map-outline" size={64} color="#BDC3C7" />
          <Text style={[styles.emptyText, dynamicStyles.text]}>
            No se pudieron ubicar direcciones
          </Text>
          <Text style={[styles.emptySubtext, dynamicStyles.subtext]}>
            Total: {allPersons.length} personas
          </Text>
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
  map: { flex: 1, marginTop: 85 },
  loadingText: { marginTop: 16, fontSize: 16 },
  loadingSubtext: { marginTop: 8, fontSize: 14 },
  emptyText: { marginTop: 16, fontSize: 16 },
  emptySubtext: { marginTop: 8, fontSize: 14 },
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
