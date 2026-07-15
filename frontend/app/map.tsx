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
  FlatList,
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

export default function MapScreen() {
  const router = useRouter();
  const { location, tipo } = useLocalSearchParams<{ location: string; tipo: string }>();
  const { isDarkMode } = useTheme();
  const webViewRef = useRef<WebView>(null);
  
  const [loading, setLoading] = useState(true);
  const [allPersons, setAllPersons] = useState<Person[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const [mapReady, setMapReady] = useState(false);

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
      setLoading(false);
      
    } catch (error) {
      console.error('Error fetching persons:', error);
      Alert.alert('Error', 'No se pudieron cargar las personas');
      setLoading(false);
    }
  }, [location, tipo]);

  useEffect(() => {
    fetchPersons();
  }, [fetchPersons]);

  const generateMapHtml = () => {
    const markerColor = tipoColors[tipo] || '#4A90E2';
    const colorHex = markerColor.replace('#', '');
    
    // Create markers data
    const markersData = allPersons.map((p, index) => ({
      index: index + 1,
      nombre: p.nombre,
      direccion: p.direccion || 'Sin dirección',
      whatsapp: p.whatsapp || '',
      row_index: p.row_index,
    }));

    // Default center (Argentina)
    const defaultCenter = { lat: -38.9516, lng: -68.0591 };

    return `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    #map { width: 100%; height: 100%; }
    .loading { 
      display: flex; 
      justify-content: center; 
      align-items: center; 
      height: 100%; 
      font-size: 16px; 
      color: #666;
      flex-direction: column;
      gap: 12px;
    }
    .spinner {
      width: 40px;
      height: 40px;
      border: 4px solid #f3f3f3;
      border-top: 4px solid ${markerColor};
      border-radius: 50%;
      animation: spin 1s linear infinite;
    }
    @keyframes spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    .gm-style-iw { max-width: 250px !important; }
    .info-window { padding: 8px; }
    .info-window h3 { margin: 0 0 4px 0; font-size: 14px; color: ${markerColor}; }
    .info-window p { margin: 0; font-size: 12px; color: #666; }
    .info-window .index { 
      display: inline-block;
      background: ${markerColor};
      color: white;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      text-align: center;
      line-height: 20px;
      font-size: 11px;
      margin-right: 6px;
    }
  </style>
</head>
<body>
  <div id="map">
    <div class="loading">
      <div class="spinner"></div>
      <span>Cargando mapa...</span>
    </div>
  </div>
  
  <script>
    const markersData = ${JSON.stringify(markersData)};
    const defaultCenter = ${JSON.stringify(defaultCenter)};
    const markerColor = '${markerColor}';
    
    function initMap() {
      const map = new google.maps.Map(document.getElementById('map'), {
        zoom: 13,
        center: defaultCenter,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      
      const bounds = new google.maps.LatLngBounds();
      const geocoder = new google.maps.Geocoder();
      let markersProcessed = 0;
      
      markersData.forEach((data, index) => {
        if (!data.direccion || data.direccion === 'Sin dirección') {
          markersProcessed++;
          return;
        }
        
        // Add delay to avoid rate limiting
        setTimeout(() => {
          geocoder.geocode({ address: data.direccion }, (results, status) => {
            markersProcessed++;
            
            if (status === 'OK' && results[0]) {
              const position = results[0].geometry.location;
              
              const marker = new google.maps.Marker({
                map: map,
                position: position,
                title: data.nombre,
                label: {
                  text: String(data.index),
                  color: 'white',
                  fontSize: '11px',
                  fontWeight: 'bold'
                },
                icon: {
                  path: google.maps.SymbolPath.CIRCLE,
                  fillColor: markerColor,
                  fillOpacity: 1,
                  strokeColor: 'white',
                  strokeWeight: 2,
                  scale: 15,
                }
              });
              
              bounds.extend(position);
              
              marker.addListener('click', () => {
                window.ReactNativeWebView.postMessage(JSON.stringify({
                  type: 'markerClick',
                  data: data
                }));
              });
              
              // Fit bounds after all markers
              if (markersProcessed === markersData.length) {
                if (!bounds.isEmpty()) {
                  map.fitBounds(bounds, { padding: 50 });
                }
              }
            }
          });
        }, index * 200); // 200ms delay between each geocode
      });
      
      // If no markers, still notify ready
      if (markersData.length === 0) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'mapReady' }));
      }
    }
    
    // Error handler
    function handleError() {
      document.getElementById('map').innerHTML = '<div class="loading">Error al cargar el mapa</div>';
    }
  </script>
  <script 
    src="https://maps.googleapis.com/maps/api/js?key=AIzaSyBFw0Qbyq9zTFTd-tUY6dZWTgaQzuU17R8&callback=initMap" 
    async 
    defer
    onerror="handleError()"
  ></script>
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
      } else if (message.type === 'mapReady') {
        setMapReady(true);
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

  const goToPersonDetail = () => {
    if (!selectedPerson) return;
    router.push(`/person-detail?location=${encodeURIComponent(location)}&person=${encodeURIComponent(JSON.stringify(selectedPerson))}`);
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
        <Text style={[styles.loadingText, dynamicStyles.text]}>Cargando...</Text>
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
          <Text style={styles.badgeText}>{allPersons.length}</Text>
        </View>
      </View>

      {/* Map */}
      {allPersons.length > 0 ? (
        <WebView
          ref={webViewRef}
          style={styles.map}
          source={{ html: generateMapHtml() }}
          onMessage={handleWebViewMessage}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          scrollEnabled={true}
          onError={(e) => console.error('WebView error:', e)}
        />
      ) : (
        <View style={[styles.map, styles.centered]}>
          <Ionicons name="map-outline" size={64} color="#BDC3C7" />
          <Text style={[styles.emptyText, dynamicStyles.text]}>
            No hay personas de tipo {tipo}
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
            #{selectedPerson.row_index}
          </Text>

          {/* Action buttons */}
          <View style={styles.actionButtons}>
            <TouchableOpacity style={styles.actionBtn} onPress={() => setSelectedPerson(null)}>
              <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
            </TouchableOpacity>
            
            {selectedPerson.whatsapp && (
              <TouchableOpacity style={styles.actionBtn} onPress={openWhatsApp}>
                <Ionicons name="logo-whatsapp" size={26} color="#25D366" />
              </TouchableOpacity>
            )}
            
            <TouchableOpacity style={styles.actionBtn} onPress={openNavigation}>
              <Ionicons name="navigate" size={26} color="#E74C3C" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.actionBtn} onPress={goToPersonDetail}>
              <Ionicons name="create-outline" size={26} color="#4A90E2" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.actionBtn} onPress={openNavigation}>
              <Ionicons name="car" size={26} color="#2C3E50" />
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
    backgroundColor: 'rgba(255,255,255,0.95)',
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
    marginTop: 85,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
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
    paddingBottom: 30,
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
    fontSize: 17,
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
    paddingTop: 14,
  },
  actionBtn: {
    padding: 10,
  },
});
