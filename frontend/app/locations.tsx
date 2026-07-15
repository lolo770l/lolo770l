import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  SectionList,
  ActivityIndicator,
  Alert,
  Switch
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/contexts/ThemeContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface Location {
  name: string;
  sheet_id: string;
  province: string;
}

interface Section {
  title: string;
  data: Location[];
}

export default function LocationsScreen() {
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [userEmail, setUserEmail] = useState('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [allowedProvinces, setAllowedProvinces] = useState<string[]>([]);
  const router = useRouter();
  const { isDark, toggleTheme, colors } = useTheme();

  useEffect(() => {
    loadLocations();
  }, []);

  const loadLocations = async () => {
    try {
      const email = await storage.getItem('user_email', '');
      const superAdmin = await storage.getItem('is_super_admin', 'false');
      if (!email) {
        router.replace('/');
        return;
      }
      setUserEmail(email);
      setIsSuperAdmin(superAdmin === 'true');

      // First, get allowed provinces for this user
      const provincesResponse = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/users/my-provinces`, {
        headers: { 'authorization': email },
      });
      
      let userProvinces: string[] = [];
      let isUserSuperAdmin = false;
      
      if (provincesResponse.ok) {
        const provincesData = await provincesResponse.json();
        userProvinces = provincesData.provinces || [];
        isUserSuperAdmin = provincesData.is_super_admin || false;
      }
      
      setAllowedProvinces(userProvinces);

      const response = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/locations`, {
        headers: {
          'authorization': email,
        },
      });

      if (!response.ok) {
        throw new Error('Error al cargar localidades');
      }

      const data: Location[] = await response.json();
      
      // Group by province
      const grouped: { [key: string]: Location[] } = {};
      data.forEach(location => {
        const province = location.province || 'Sin Provincia';
        
        // Filter by allowed provinces (unless super admin or has "*")
        if (isUserSuperAdmin || userProvinces.includes('*') || userProvinces.includes(province) || userProvinces.length === 0) {
          if (!grouped[province]) {
            grouped[province] = [];
          }
          grouped[province].push(location);
        }
      });

      // Convert to sections array
      const sectionsArray: Section[] = Object.keys(grouped)
        .sort()
        .map(province => ({
          title: province,
          data: grouped[province],
        }));

      setSections(sectionsArray);
    } catch (error) {
      console.error('Error loading locations:', error);
      Alert.alert('Error', 'No se pudieron cargar las localidades');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectLocation = (location: Location) => {
    router.push(`/persons?location=${encodeURIComponent(location.name)}`);
  };

  const handleLogout = async () => {
    await storage.removeItem('user_email');
    await storage.removeItem('is_super_admin');
    router.replace('/');
  };

  const handleManageUsers = () => {
    router.push('/manage-users');
  };

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
          Cargando localidades...
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.headerLeft}>
          <Text style={[styles.title, { color: colors.text }]}>Localidades</Text>
          <Text style={[styles.userEmail, { color: colors.textSecondary }]}>{userEmail}</Text>
        </View>
        <View style={styles.headerRight}>
          <View style={styles.themeToggle}>
            <Ionicons 
              name={isDark ? "moon" : "sunny"} 
              size={20} 
              color={colors.textSecondary} 
            />
            <Switch
              value={isDark}
              onValueChange={toggleTheme}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor="#fff"
            />
          </View>
          <TouchableOpacity onPress={() => router.push('/statistics')} style={styles.statsButton}>
            <Ionicons name="stats-chart" size={24} color={colors.primary} />
          </TouchableOpacity>
          {isSuperAdmin && (
            <TouchableOpacity onPress={handleManageUsers} style={styles.manageButton}>
              <Ionicons name="people" size={24} color={colors.primary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
            <Ionicons name="log-out-outline" size={24} color={colors.danger} />
          </TouchableOpacity>
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.sheet_id}
        contentContainerStyle={styles.listContent}
        renderSectionHeader={({ section: { title } }) => (
          <View style={[styles.sectionHeader, { backgroundColor: colors.background }]}>
            <Ionicons name="locate" size={20} color={colors.primary} />
            <Text style={[styles.sectionHeaderText, { color: colors.text }]}>
              {title}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => handleSelectLocation(item)}
          >
            <Ionicons name="location" size={32} color={colors.primary} />
            <Text style={[styles.locationName, { color: colors.text }]}>{item.name}</Text>
            <Ionicons name="chevron-forward" size={24} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  header: {
    padding: 24,
    paddingTop: 60,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  headerLeft: {
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  themeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  userEmail: {
    fontSize: 14,
    marginTop: 4,
  },
  manageButton: {
    padding: 8,
  },
  statsButton: {
    padding: 8,
  },
  logoutButton: {
    padding: 8,
  },
  listContent: {
    padding: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    gap: 8,
    marginTop: 8,
  },
  sectionHeaderText: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  locationCard: {
    borderRadius: 12,
    padding: 20,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    borderWidth: 1,
  },
  locationName: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 16,
  },
});
