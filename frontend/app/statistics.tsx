import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/contexts/ThemeContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface LocationStats {
  tfilin: number;
  vela: number;
  mezuza: number;
  ois: number;
  kit: number;
  'dvar tora': number;
  visitas: number;
  encontrados: number;
  province: string;
}

interface Statistics {
  by_location: { [key: string]: LocationStats };
  by_province: { [key: string]: LocationStats };
  general: { [key: string]: number };
  total_visits: number;
  total_encontrados: number;
}

export default function StatisticsScreen() {
  const router = useRouter();
  const { isDarkMode } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState<Statistics | null>(null);
  const [selectedView, setSelectedView] = useState<'general' | 'province' | 'location'>('general');
  const [error, setError] = useState<string | null>(null);

  const trackedItems = ['tfilin', 'vela', 'mezuza', 'ois', 'kit', 'dvar tora'];

  const fetchStatistics = useCallback(async () => {
    try {
      setError(null);
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/statistics`, {
        headers: {
          'authorization': email,
        },
      });

      if (!response.ok) {
        throw new Error('Error al cargar estadísticas');
      }

      const data = await response.json();
      setStats(data);
    } catch (err) {
      console.error('Error fetching statistics:', err);
      setError('No se pudieron cargar las estadísticas');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchStatistics();
  }, [fetchStatistics]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchStatistics();
  }, [fetchStatistics]);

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
  };

  const renderStatItem = (label: string, value: number, icon: string, color: string) => (
    <View style={styles.statItem} key={label}>
      <View style={[styles.statIcon, { backgroundColor: `${color}20` }]}>
        <Ionicons name={icon as any} size={20} color={color} />
      </View>
      <Text style={[styles.statLabel, dynamicStyles.subtext]}>{label}</Text>
      <Text style={[styles.statValue, dynamicStyles.text]}>{value}</Text>
    </View>
  );

  const getItemIcon = (item: string): string => {
    const icons: { [key: string]: string } = {
      'tfilin': 'ribbon',
      'vela': 'flame',
      'mezuza': 'home',
      'ois': 'book',
      'kit': 'gift',
      'dvar tora': 'document-text',
    };
    return icons[item] || 'ellipse';
  };

  const getItemColor = (item: string): string => {
    const colors: { [key: string]: string } = {
      'tfilin': '#4A90E2',
      'vela': '#F39C12',
      'mezuza': '#27AE60',
      'ois': '#9B59B6',
      'kit': '#E74C3C',
      'dvar tora': '#1ABC9C',
    };
    return colors[item] || '#7F8C8D';
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <ActivityIndicator size="large" color="#4A90E2" />
        <Text style={[styles.loadingText, dynamicStyles.text]}>Cargando estadísticas...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, styles.centered, dynamicStyles.container]}>
        <Ionicons name="alert-circle" size={48} color="#E74C3C" />
        <Text style={[styles.errorText, dynamicStyles.text]}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={fetchStatistics}>
          <Text style={styles.retryButtonText}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, dynamicStyles.container]}>
      <View style={[styles.header, dynamicStyles.header]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={isDarkMode ? '#fff' : '#2C3E50'} />
        </TouchableOpacity>
        <Text style={[styles.title, dynamicStyles.title]}>Estadísticas</Text>
        <TouchableOpacity onPress={onRefresh} style={styles.refreshButton}>
          <Ionicons name="refresh" size={24} color={isDarkMode ? '#fff' : '#2C3E50'} />
        </TouchableOpacity>
      </View>

      {/* View Selector */}
      <View style={styles.viewSelector}>
        <TouchableOpacity
          style={[styles.viewButton, selectedView === 'general' && styles.viewButtonActive]}
          onPress={() => setSelectedView('general')}
        >
          <Text style={[styles.viewButtonText, selectedView === 'general' && styles.viewButtonTextActive]}>
            General
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.viewButton, selectedView === 'province' && styles.viewButtonActive]}
          onPress={() => setSelectedView('province')}
        >
          <Text style={[styles.viewButtonText, selectedView === 'province' && styles.viewButtonTextActive]}>
            Por Provincia
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.viewButton, selectedView === 'location' && styles.viewButtonActive]}
          onPress={() => setSelectedView('location')}
        >
          <Text style={[styles.viewButtonText, selectedView === 'location' && styles.viewButtonTextActive]}>
            Por Localidad
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* General View */}
        {selectedView === 'general' && stats && (
          <View style={[styles.card, dynamicStyles.card]}>
            <Text style={[styles.cardTitle, dynamicStyles.text]}>
              <Ionicons name="globe" size={20} color="#4A90E2" /> Total General
            </Text>
            
            <View style={styles.summaryRow}>
              <View style={[styles.summaryBox, { backgroundColor: '#4A90E220' }]}>
                <Text style={styles.summaryNumber}>{stats.total_visits}</Text>
                <Text style={[styles.summaryLabel, dynamicStyles.subtext]}>Visitas</Text>
              </View>
              <View style={[styles.summaryBox, { backgroundColor: '#27AE6020' }]}>
                <Text style={[styles.summaryNumber, { color: '#27AE60' }]}>{stats.total_encontrados}</Text>
                <Text style={[styles.summaryLabel, dynamicStyles.subtext]}>Encontrados</Text>
              </View>
            </View>

            <View style={styles.statsGrid}>
              {trackedItems.map(item => 
                renderStatItem(
                  item.charAt(0).toUpperCase() + item.slice(1),
                  stats.general[item] || 0,
                  getItemIcon(item),
                  getItemColor(item)
                )
              )}
            </View>
          </View>
        )}

        {/* Province View */}
        {selectedView === 'province' && stats && (
          <>
            {Object.entries(stats.by_province).map(([province, data]) => (
              <View key={province} style={[styles.card, dynamicStyles.card]}>
                <Text style={[styles.cardTitle, dynamicStyles.text]}>
                  <Ionicons name="map" size={20} color="#9B59B6" /> {province}
                </Text>
                
                <View style={styles.summaryRow}>
                  <View style={[styles.summaryBoxSmall, { backgroundColor: '#4A90E220' }]}>
                    <Text style={styles.summaryNumberSmall}>{data.visitas}</Text>
                    <Text style={[styles.summaryLabelSmall, dynamicStyles.subtext]}>Visitas</Text>
                  </View>
                  <View style={[styles.summaryBoxSmall, { backgroundColor: '#27AE6020' }]}>
                    <Text style={[styles.summaryNumberSmall, { color: '#27AE60' }]}>{data.encontrados}</Text>
                    <Text style={[styles.summaryLabelSmall, dynamicStyles.subtext]}>Encontrados</Text>
                  </View>
                </View>

                <View style={styles.statsGrid}>
                  {trackedItems.map(item => 
                    renderStatItem(
                      item.charAt(0).toUpperCase() + item.slice(1),
                      data[item as keyof LocationStats] as number || 0,
                      getItemIcon(item),
                      getItemColor(item)
                    )
                  )}
                </View>
              </View>
            ))}
            {Object.keys(stats.by_province).length === 0 && (
              <View style={[styles.emptyState, dynamicStyles.card]}>
                <Ionicons name="information-circle" size={48} color="#7F8C8D" />
                <Text style={[styles.emptyText, dynamicStyles.subtext]}>No hay datos por provincia</Text>
              </View>
            )}
          </>
        )}

        {/* Location View */}
        {selectedView === 'location' && stats && (
          <>
            {Object.entries(stats.by_location).map(([location, data]) => (
              <View key={location} style={[styles.card, dynamicStyles.card]}>
                <Text style={[styles.cardTitle, dynamicStyles.text]}>
                  <Ionicons name="location" size={20} color="#E74C3C" /> {location}
                </Text>
                <Text style={[styles.provinceTag, dynamicStyles.subtext]}>
                  {data.province}
                </Text>
                
                <View style={styles.summaryRow}>
                  <View style={[styles.summaryBoxSmall, { backgroundColor: '#4A90E220' }]}>
                    <Text style={styles.summaryNumberSmall}>{data.visitas}</Text>
                    <Text style={[styles.summaryLabelSmall, dynamicStyles.subtext]}>Visitas</Text>
                  </View>
                  <View style={[styles.summaryBoxSmall, { backgroundColor: '#27AE6020' }]}>
                    <Text style={[styles.summaryNumberSmall, { color: '#27AE60' }]}>{data.encontrados}</Text>
                    <Text style={[styles.summaryLabelSmall, dynamicStyles.subtext]}>Encontrados</Text>
                  </View>
                </View>

                <View style={styles.statsGrid}>
                  {trackedItems.map(item => 
                    renderStatItem(
                      item.charAt(0).toUpperCase() + item.slice(1),
                      data[item as keyof LocationStats] as number || 0,
                      getItemIcon(item),
                      getItemColor(item)
                    )
                  )}
                </View>
              </View>
            ))}
            {Object.keys(stats.by_location).length === 0 && (
              <View style={[styles.emptyState, dynamicStyles.card]}>
                <Ionicons name="information-circle" size={48} color="#7F8C8D" />
                <Text style={[styles.emptyText, dynamicStyles.subtext]}>No hay datos por localidad</Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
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
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  backButton: {
    padding: 8,
  },
  refreshButton: {
    padding: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  viewSelector: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
  },
  viewButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#E1E8ED',
    alignItems: 'center',
  },
  viewButtonActive: {
    backgroundColor: '#4A90E2',
  },
  viewButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#7F8C8D',
  },
  viewButtonTextActive: {
    color: '#fff',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  card: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  provinceTag: {
    fontSize: 13,
    marginBottom: 12,
    marginTop: -8,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  summaryBox: {
    flex: 1,
    padding: 16,
    borderRadius: 10,
    alignItems: 'center',
  },
  summaryBoxSmall: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  summaryNumber: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#4A90E2',
  },
  summaryNumberSmall: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#4A90E2',
  },
  summaryLabel: {
    fontSize: 14,
    marginTop: 4,
  },
  summaryLabelSmall: {
    fontSize: 12,
    marginTop: 2,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statItem: {
    width: '30%',
    alignItems: 'center',
    paddingVertical: 10,
  },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  statLabel: {
    fontSize: 11,
    textAlign: 'center',
  },
  statValue: {
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 2,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  errorText: {
    marginTop: 16,
    fontSize: 16,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 16,
    backgroundColor: '#4A90E2',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontWeight: '600',
  },
  emptyState: {
    padding: 40,
    alignItems: 'center',
    borderRadius: 12,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 16,
  },
});
