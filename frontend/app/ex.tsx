import React, { useState, useEffect, useCallback } from 'react';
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
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/contexts/ThemeContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface ExPerson {
  row_index: number;
  nombre: string;
  info: string | null;
  telefono: string | null;
  direccion: string | null;
  observaciones: string | null;
}

export default function ExScreen() {
  const { location } = useLocalSearchParams<{ location: string }>();
  const router = useRouter();
  const { isDarkMode } = useTheme();
  
  const [persons, setPersons] = useState<ExPerson[]>([]);
  const [filteredPersons, setFilteredPersons] = useState<ExPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedItems, setExpandedItems] = useState<Set<number>>(new Set());

  const fetchExPersons = useCallback(async () => {
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/ex/${encodeURIComponent(location)}`,
        {
          headers: { 'authorization': email },
        }
      );

      if (!response.ok) throw new Error('Error al cargar datos');

      const data: ExPerson[] = await response.json();
      setPersons(data);
      setFilteredPersons(data);
    } catch (error) {
      console.error('Error fetching ex persons:', error);
      Alert.alert('Error', 'No se pudieron cargar los datos de Ex');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [location]);

  useEffect(() => {
    fetchExPersons();
  }, [fetchExPersons]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredPersons(persons);
    } else {
      const query = searchQuery.toLowerCase();
      const filtered = persons.filter(p => 
        p.nombre.toLowerCase().includes(query) ||
        (p.info && p.info.toLowerCase().includes(query))
      );
      setFilteredPersons(filtered);
    }
  }, [searchQuery, persons]);

  const toggleExpand = (rowIndex: number) => {
    setExpandedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(rowIndex)) {
        newSet.delete(rowIndex);
      } else {
        newSet.add(rowIndex);
      }
      return newSet;
    });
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
    subtext: {
      color: isDarkMode ? '#95A5A6' : '#7F8C8D',
    },
    searchContainer: {
      backgroundColor: isDarkMode ? '#16213e' : '#fff',
    },
    searchInput: {
      color: isDarkMode ? '#E1E8ED' : '#2C3E50',
    },
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <ActivityIndicator size="large" color="#9B59B6" />
        <Text style={[styles.loadingText, dynamicStyles.text]}>Cargando Ex...</Text>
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
          <Ionicons name="people" size={24} color="#9B59B6" />
          <Text style={[styles.title, dynamicStyles.title]}>Ex - {location}</Text>
        </View>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{persons.length}</Text>
        </View>
      </View>

      <View style={[styles.searchContainer, dynamicStyles.searchContainer]}>
        <Ionicons name="search" size={20} color="#7F8C8D" style={styles.searchIcon} />
        <TextInput
          style={[styles.searchInput, dynamicStyles.searchInput]}
          placeholder="Buscar por nombre..."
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
            onRefresh={() => {
              setRefreshing(true);
              fetchExPersons();
            }}
            colors={['#9B59B6']}
          />
        }
        renderItem={({ item, index }) => {
          const isExpanded = expandedItems.has(item.row_index);
          
          return (
            <TouchableOpacity 
              style={[styles.card, dynamicStyles.card]}
              onPress={() => toggleExpand(item.row_index)}
              activeOpacity={0.7}
            >
              <View style={styles.cardHeader}>
                <View style={styles.indexBadge}>
                  <Text style={styles.indexText}>{index + 1}</Text>
                </View>
                <Text style={[styles.nombre, dynamicStyles.text]} numberOfLines={isExpanded ? undefined : 1}>
                  {item.nombre}
                </Text>
                <Ionicons 
                  name={isExpanded ? 'chevron-up' : 'chevron-down'} 
                  size={20} 
                  color="#9B59B6" 
                />
              </View>
              
              {isExpanded && item.info && (
                <View style={styles.infoContainer}>
                  {item.info.split(' | ').map((part, i) => (
                    <Text key={i} style={[styles.infoText, dynamicStyles.subtext]}>
                      • {part}
                    </Text>
                  ))}
                </View>
              )}
              
              {!isExpanded && item.info && (
                <Text style={[styles.previewText, dynamicStyles.subtext]} numberOfLines={1}>
                  {item.info}
                </Text>
              )}
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="people-outline" size={64} color="#BDC3C7" />
            <Text style={[styles.emptyText, dynamicStyles.text]}>
              {searchQuery ? 'No se encontraron resultados' : 'No hay datos en la hoja Ex'}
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
    backgroundColor: '#9B59B6',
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
  searchContainer: {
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
  },
  listContent: {
    padding: 16,
    paddingTop: 0,
  },
  card: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  indexBadge: {
    backgroundColor: '#9B59B6',
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  indexText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 12,
  },
  nombre: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
  },
  previewText: {
    fontSize: 13,
    marginTop: 8,
    marginLeft: 40,
  },
  infoContainer: {
    marginTop: 12,
    marginLeft: 40,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E1E8ED',
  },
  infoText: {
    fontSize: 13,
    marginBottom: 6,
    lineHeight: 20,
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
