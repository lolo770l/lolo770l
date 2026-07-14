import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  Alert
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface Location {
  name: string;
  sheet_id: string;
}

export default function LocationsScreen() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [userEmail, setUserEmail] = useState('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const router = useRouter();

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

      const response = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/locations`, {
        headers: {
          'authorization': email,
        },
      });

      if (!response.ok) {
        throw new Error('Error al cargar localidades');
      }

      const data = await response.json();
      setLocations(data);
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
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#4A90E2" />
        <Text style={styles.loadingText}>Cargando localidades...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.title}>Selecciona Localidad</Text>
          <Text style={styles.userEmail}>{userEmail}</Text>
        </View>
        <View style={styles.headerRight}>
          {isSuperAdmin && (
            <TouchableOpacity onPress={handleManageUsers} style={styles.manageButton}>
              <Ionicons name="people" size={24} color="#4A90E2" />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
            <Ionicons name="log-out-outline" size={24} color="#E74C3C" />
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={locations}
        keyExtractor={(item) => item.sheet_id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.locationCard}
            onPress={() => handleSelectLocation(item)}
          >
            <Ionicons name="location" size={32} color="#4A90E2" />
            <Text style={styles.locationName}>{item.name}</Text>
            <Ionicons name="chevron-forward" size={24} color="#BDC3C7" />
          </TouchableOpacity>
        )}
      />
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
    padding: 24,
    paddingTop: 60,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E1E8ED',
  },
  headerLeft: {
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2C3E50',
  },
  userEmail: {
    fontSize: 14,
    color: '#7F8C8D',
    marginTop: 4,
  },
  manageButton: {
    padding: 8,
  },
  logoutButton: {
    padding: 8,
  },
  listContent: {
    padding: 16,
  },
  locationCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  locationName: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: '#2C3E50',
    marginLeft: 16,
  },
});
