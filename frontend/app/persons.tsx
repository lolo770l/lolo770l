import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  Alert,
  TextInput,
  RefreshControl,
  Linking,
  Platform,
  ActionSheetIOS
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface Person {
  row_index: number;
  nombre: string;
  whatsapp: string;
  otros_contacto: string;
  direccion: string;
  direccion_secundaria: string | null;
  mail: string;
  referencia: string;
  observaciones: string;
  tipo_entrega: string;
  antes_contacto: boolean | null;
  antes_notas: string | null;
  despues_encontrado: boolean | null;
  despues_que_hizo: string | null;
}

export default function PersonsScreen() {
  const { location } = useLocalSearchParams<{ location: string }>();
  const [persons, setPersons] = useState<Person[]>([]);
  const [filteredPersons, setFilteredPersons] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [stats, setStats] = useState({ total: 0, contactados: 0, sin_contactar: 0 });
  const router = useRouter();

  useEffect(() => {
    loadPersons();
  }, []);

  useEffect(() => {
    filterPersons();
  }, [searchQuery, persons]);

  const loadPersons = async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      }

      const email = await storage.getItem('user_email', '');
      if (!email) {
        router.replace('/');
        return;
      }
      setUserEmail(email);

      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}`,
        {
          headers: {
            'authorization': email,
          },
        }
      );

      if (!response.ok) {
        throw new Error('Error al cargar personas');
      }

      const data = await response.json();
      
      // Load "antes de ir" data from local storage for each person
      const personsWithLocalData = await Promise.all(
        data.map(async (person: Person) => {
          const beforeVisitKey = `before_visit_${location}_${person.row_index}`;
          const beforeVisitData = await storage.getItem(beforeVisitKey, '');
          if (beforeVisitData) {
            const parsed = JSON.parse(beforeVisitData);
            return {
              ...person,
              antes_contacto: parsed.contacto,
              antes_notas: parsed.notas,
            };
          }
          return person;
        })
      );
      
      setPersons(personsWithLocalData);
      
      // Calculate stats
      const contactados = personsWithLocalData.filter(p => p.antes_contacto !== null).length;
      setStats({
        total: personsWithLocalData.length,
        contactados,
        sin_contactar: personsWithLocalData.length - contactados,
      });
    } catch (error) {
      console.error('Error loading persons:', error);
      Alert.alert('Error', 'No se pudieron cargar los datos');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const filterPersons = () => {
    if (!searchQuery.trim()) {
      // Sort by tipo_entrega: Tank first, then Caminando, then Pendiente
      const sorted = [...persons].sort((a, b) => {
        const order = { 'tank': 1, 'caminando': 2, 'pendiente': 3 };
        const aType = a.tipo_entrega.toLowerCase();
        const bType = b.tipo_entrega.toLowerCase();
        
        const aOrder = aType.includes('tank') ? order.tank : 
                       aType.includes('caminando') ? order.caminando : 
                       order.pendiente;
        const bOrder = bType.includes('tank') ? order.tank : 
                       bType.includes('caminando') ? order.caminando : 
                       order.pendiente;
        
        return aOrder - bOrder;
      });
      setFilteredPersons(sorted);
      return;
    }

    const query = searchQuery.toLowerCase();
    const filtered = persons.filter(
      (person) =>
        person.nombre.toLowerCase().includes(query) ||
        person.direccion.toLowerCase().includes(query) ||
        person.whatsapp.includes(query)
    );
    
    // Also sort filtered results
    const sorted = filtered.sort((a, b) => {
      const order = { 'tank': 1, 'caminando': 2, 'pendiente': 3 };
      const aType = a.tipo_entrega.toLowerCase();
      const bType = b.tipo_entrega.toLowerCase();
      
      const aOrder = aType.includes('tank') ? order.tank : 
                     aType.includes('caminando') ? order.caminando : 
                     order.pendiente;
      const bOrder = bType.includes('tank') ? order.tank : 
                     bType.includes('caminando') ? order.caminando : 
                     order.pendiente;
      
      return aOrder - bOrder;
    });
    
    setFilteredPersons(sorted);
  };

  const handlePersonPress = (person: Person) => {
    router.push({
      pathname: '/person-detail',
      params: {
        location,
        personData: JSON.stringify(person),
      },
    });
  };

  const openWhatsApp = (phone: string) => {
    if (phone) {
      const cleanPhone = phone.replace(/[^0-9]/g, '');
      Linking.openURL(`whatsapp://send?phone=${cleanPhone}`).catch(() => {
        Alert.alert('Error', 'No se pudo abrir WhatsApp');
      });
    }
  };

  const openMaps = (address: string) => {
    if (!address || !address.trim()) return;

    const encodedAddress = encodeURIComponent(address);
    
    const options = [
      {
        name: 'Google Maps',
        url: Platform.select({
          ios: `comgooglemaps://?q=${encodedAddress}`,
          android: `google.navigation:q=${encodedAddress}`,
        }),
        webUrl: `https://www.google.com/maps/search/?api=1&query=${encodedAddress}`,
      },
      {
        name: 'Waze',
        url: `waze://?q=${encodedAddress}`,
        webUrl: `https://waze.com/ul?q=${encodedAddress}`,
      },
      {
        name: 'Apple Maps',
        url: `maps://app?q=${encodedAddress}`,
        webUrl: null,
      },
    ];

    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...options.map(o => o.name), 'Cancelar'],
          cancelButtonIndex: options.length,
          title: 'Abrir con:',
        },
        (buttonIndex) => {
          if (buttonIndex < options.length) {
            const selected = options[buttonIndex];
            Linking.canOpenURL(selected.url!).then((supported) => {
              if (supported) {
                Linking.openURL(selected.url!);
              } else if (selected.webUrl) {
                Linking.openURL(selected.webUrl);
              } else {
                Alert.alert('Error', `${selected.name} no está instalado`);
              }
            });
          }
        }
      );
    } else {
      // Android: Show custom alert
      Alert.alert(
        'Abrir con:',
        'Selecciona la app de navegación',
        [
          ...options.map(option => ({
            text: option.name,
            onPress: () => {
              Linking.canOpenURL(option.url!).then((supported) => {
                if (supported) {
                  Linking.openURL(option.url!);
                } else if (option.webUrl) {
                  Linking.openURL(option.webUrl);
                } else {
                  Alert.alert('Error', `${option.name} no está instalado`);
                }
              });
            },
          })),
          { text: 'Cancelar', style: 'cancel' },
        ]
      );
    }
  };

  const getStatusIcon = (person: Person) => {
    if (person.despues_encontrado) {
      return { name: 'checkmark-circle' as const, color: '#27AE60' };
    }
    if (person.antes_contacto) {
      return { name: 'call' as const, color: '#F39C12' };
    }
    return { name: 'ellipse-outline' as const, color: '#BDC3C7' };
  };

  const getTipoEntregaIcon = (tipo: string) => {
    const tipoLower = tipo.toLowerCase().trim();
    if (tipoLower.includes('tank')) {
      return { type: 'icon' as const, name: 'car' as const, color: '#3498DB' };
    }
    if (tipoLower.includes('caminando')) {
      return { type: 'icon' as const, name: 'walk' as const, color: '#9B59B6' };
    }
    if (tipoLower.includes('pendiente')) {
      return { type: 'text' as const, text: 'Pendiente', color: '#E74C3C' };
    }
    return null;
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#4A90E2" />
        <Text style={styles.loadingText}>Cargando personas...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color="#2C3E50" />
        </TouchableOpacity>
        <View style={styles.headerTextContainer}>
          <Text style={styles.title}>{location}</Text>
          <Text style={styles.subtitle}>
            {stats.total} personas • {stats.contactados} contactados • {stats.sin_contactar} sin contactar
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => router.push(`/add-person?location=${encodeURIComponent(location)}`)}
          style={styles.addButton}
        >
          <Ionicons name="add" size={28} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color="#7F8C8D" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Buscar por nombre, dirección..."
          placeholderTextColor="#95A5A6"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Ionicons name="close-circle" size={20} color="#7F8C8D" />
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        data={filteredPersons}
        keyExtractor={(item) => item.row_index.toString()}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadPersons(true)}
            colors={['#4A90E2']}
          />
        }
        renderItem={({ item }) => {
          const status = getStatusIcon(item);
          const hasWhatsApp = item.whatsapp && item.whatsapp.trim() !== '';
          const hasDireccion = item.direccion && item.direccion.trim() !== '';
          
          // Get antes de ir status
          const antesContacto = item.antes_contacto;
          const antesNotas = item.antes_notas;
          
          // Get tipo entrega icon
          const tipoIcon = getTipoEntregaIcon(item.tipo_entrega);
          
          return (
            <TouchableOpacity
              style={styles.personCard}
              onPress={() => handlePersonPress(item)}
            >
              <Ionicons name={status.name} size={24} color={status.color} />
              <View style={styles.personInfo}>
                <View style={styles.nameRow}>
                  <Text style={styles.personName}>{item.nombre}</Text>
                  {tipoIcon && tipoIcon.type === 'icon' && (
                    <Ionicons name={tipoIcon.name} size={18} color={tipoIcon.color} />
                  )}
                  {tipoIcon && tipoIcon.type === 'text' && (
                    <Text style={[styles.pendienteBadge, { color: tipoIcon.color }]}>
                      {tipoIcon.text}
                    </Text>
                  )}
                  {antesContacto !== null && (
                    <View style={[
                      styles.contactBadge,
                      { backgroundColor: antesContacto ? '#27AE60' : '#E74C3C' }
                    ]}>
                      <Text style={styles.contactBadgeText}>
                        {antesContacto ? 'Contactado' : 'No contactado'}
                      </Text>
                    </View>
                  )}
                </View>
                {antesNotas && (
                  <Text style={styles.notasText} numberOfLines={1}>
                    {antesNotas}
                  </Text>
                )}
              </View>
              
              <View style={styles.actionButtons}>
                {hasDireccion && (
                  <TouchableOpacity
                    style={styles.iconButton}
                    onPress={(e) => {
                      e.stopPropagation();
                      openMaps(item.direccion);
                    }}
                  >
                    <Ionicons name="location" size={20} color="#E74C3C" />
                  </TouchableOpacity>
                )}
                {hasWhatsApp && (
                  <TouchableOpacity
                    style={styles.iconButton}
                    onPress={(e) => {
                      e.stopPropagation();
                      openWhatsApp(item.whatsapp);
                    }}
                  >
                    <Ionicons name="logo-whatsapp" size={20} color="#25D366" />
                  </TouchableOpacity>
                )}
                <Ionicons name="chevron-forward" size={20} color="#BDC3C7" style={styles.chevron} />
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="people-outline" size={64} color="#BDC3C7" />
            <Text style={styles.emptyText}>
              {searchQuery ? 'No se encontraron resultados' : 'No hay personas registradas'}
            </Text>
          </View>
        }
      />

      {/* Bottom Navigation Bar */}
      <View style={styles.bottomNav}>
        <TouchableOpacity style={[styles.navButton, styles.navButtonActive]}>
          <Ionicons name="list" size={22} color="#4A90E2" />
          <Text style={[styles.navButtonText, styles.navButtonTextActive]}>Lista</Text>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.navButton}
          onPress={() => router.push(`/map?location=${encodeURIComponent(location)}&tipo=Tank`)}
        >
          <Ionicons name="car" size={22} color="#7F8C8D" />
          <Text style={styles.navButtonText}>Tank</Text>
          <View style={[styles.navBadge, { backgroundColor: '#4A90E2' }]}>
            <Text style={styles.navBadgeText}>
              {persons.filter(p => p.tipo_entrega.toLowerCase().includes('tank')).length}
            </Text>
          </View>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.navButton}
          onPress={() => router.push(`/map?location=${encodeURIComponent(location)}&tipo=Caminando`)}
        >
          <Ionicons name="walk" size={22} color="#7F8C8D" />
          <Text style={styles.navButtonText}>Caminando</Text>
          <View style={[styles.navBadge, { backgroundColor: '#27AE60' }]}>
            <Text style={styles.navBadgeText}>
              {persons.filter(p => p.tipo_entrega.toLowerCase().includes('caminando')).length}
            </Text>
          </View>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.navButton}
          onPress={() => router.push(`/map?location=${encodeURIComponent(location)}&tipo=Pendiente`)}
        >
          <Ionicons name="time" size={22} color="#7F8C8D" />
          <Text style={styles.navButtonText}>Pendiente</Text>
          <View style={[styles.navBadge, { backgroundColor: '#F39C12' }]}>
            <Text style={styles.navBadgeText}>
              {persons.filter(p => p.tipo_entrega.toLowerCase().includes('pendiente')).length}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.navButton}
          onPress={() => router.push(`/ex?location=${encodeURIComponent(location)}`)}
        >
          <Ionicons name="people" size={22} color="#7F8C8D" />
          <Text style={styles.navButtonText}>Ex</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F7FA',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#7F8C8D',
  },
  header: {
    backgroundColor: '#fff',
    padding: 16,
    paddingTop: 60,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E1E8ED',
  },
  backButton: {
    padding: 8,
    marginRight: 8,
  },
  headerTextContainer: {
    flex: 1,
  },
  addButton: {
    backgroundColor: '#27AE60',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2C3E50',
  },
  subtitle: {
    fontSize: 14,
    color: '#7F8C8D',
    marginTop: 2,
  },
  searchContainer: {
    backgroundColor: '#fff',
    margin: 16,
    padding: 12,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#2C3E50',
  },
  listContent: {
    padding: 16,
    paddingTop: 0,
  },
  personCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  personInfo: {
    flex: 1,
    marginLeft: 12,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  personName: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2C3E50',
  },
  contactBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  contactBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#fff',
  },
  pendienteBadge: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  notasText: {
    fontSize: 13,
    color: '#2C3E50',
    marginTop: 4,
  },
  actionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F8F9FA',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E1E8ED',
  },
  chevron: {
    marginLeft: 4,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 16,
    color: '#95A5A6',
    marginTop: 16,
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#E1E8ED',
    paddingBottom: 20,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 8,
  },
  navButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    position: 'relative',
  },
  navButtonActive: {
    borderTopWidth: 2,
    borderTopColor: '#4A90E2',
    marginTop: -2,
  },
  navButtonText: {
    fontSize: 11,
    color: '#7F8C8D',
    marginTop: 4,
  },
  navButtonTextActive: {
    color: '#4A90E2',
    fontWeight: '600',
  },
  navBadge: {
    position: 'absolute',
    top: 2,
    right: '20%',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  navBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
  },
});
