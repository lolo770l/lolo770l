import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface User {
  email: string;
  added_by: string | null;
  created_at: string | null;
}

export default function ManageUsersScreen() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const router = useRouter();

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/users`, {
        headers: {
          'authorization': email,
        },
      });

      if (!response.ok) {
        throw new Error('Error al cargar usuarios');
      }

      const data = await response.json();
      setUsers(data);
    } catch (error) {
      console.error('Error loading users:', error);
      Alert.alert('Error', 'No se pudieron cargar los usuarios. Verifica que tengas permisos de administrador.');
      router.back();
    } finally {
      setLoading(false);
    }
  };

  const handleAddUser = async () => {
    if (!newEmail.trim()) {
      Alert.alert('Error', 'Por favor ingresa un email');
      return;
    }

    setAdding(true);
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/users/add`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'authorization': email,
        },
        body: JSON.stringify({ email: newEmail.trim().toLowerCase() }),
      });

      const data = await response.json();

      if (data.success) {
        Alert.alert('Éxito', data.message);
        setNewEmail('');
        loadUsers();
      } else {
        Alert.alert('Error', data.message);
      }
    } catch (error) {
      console.error('Error adding user:', error);
      Alert.alert('Error', 'No se pudo agregar el usuario');
    } finally {
      setAdding(false);
    }
  };

  const handleRemoveUser = async (userEmail: string) => {
    Alert.alert(
      'Confirmar',
      `¿Estás seguro que deseas eliminar a ${userEmail}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              const email = await storage.getItem('user_email', '');
              
              const response = await fetch(
                `${EXPO_PUBLIC_BACKEND_URL}/api/users/${encodeURIComponent(userEmail)}`,
                {
                  method: 'DELETE',
                  headers: {
                    'authorization': email,
                  },
                }
              );

              const data = await response.json();

              if (data.success) {
                Alert.alert('Éxito', data.message);
                loadUsers();
              } else {
                Alert.alert('Error', data.message);
              }
            } catch (error) {
              console.error('Error removing user:', error);
              Alert.alert('Error', 'No se pudo eliminar el usuario');
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#4A90E2" />
        <Text style={styles.loadingText}>Cargando usuarios...</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#2C3E50" />
        </TouchableOpacity>
        <Text style={styles.title}>Gestionar Usuarios</Text>
      </View>

      <View style={styles.addSection}>
        <Text style={styles.sectionTitle}>Agregar Nuevo Usuario</Text>
        <View style={styles.addForm}>
          <TextInput
            style={styles.input}
            placeholder="email@ejemplo.com"
            placeholderTextColor="#95A5A6"
            value={newEmail}
            onChangeText={setNewEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!adding}
          />
          <TouchableOpacity
            style={[styles.addButton, adding && styles.buttonDisabled]}
            onPress={handleAddUser}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Ionicons name="add" size={24} color="#fff" />
            )}
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.listSection}>
        <Text style={styles.sectionTitle}>Usuarios Autorizados ({users.length})</Text>
        <FlatList
          data={users}
          keyExtractor={(item, index) => `${item.email}-${index}`}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <View style={styles.userCard}>
              <View style={styles.userInfo}>
                <Text style={styles.userEmail}>{item.email}</Text>
                {item.added_by === 'System' ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>SUPER ADMIN</Text>
                  </View>
                ) : (
                  <Text style={styles.userMeta}>
                    Agregado por: {item.added_by}
                  </Text>
                )}
              </View>
              {item.added_by !== 'System' && (
                <TouchableOpacity
                  onPress={() => handleRemoveUser(item.email)}
                  style={styles.deleteButton}
                >
                  <Ionicons name="trash-outline" size={20} color="#E74C3C" />
                </TouchableOpacity>
              )}
            </View>
          )}
        />
      </View>
    </KeyboardAvoidingView>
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
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2C3E50',
  },
  addSection: {
    backgroundColor: '#fff',
    padding: 16,
    margin: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2C3E50',
    marginBottom: 12,
  },
  addForm: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#2C3E50',
    borderWidth: 1,
    borderColor: '#E1E8ED',
  },
  addButton: {
    backgroundColor: '#27AE60',
    borderRadius: 8,
    width: 48,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  listSection: {
    flex: 1,
    padding: 16,
    paddingTop: 0,
  },
  listContent: {
    paddingBottom: 16,
  },
  userCard: {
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
  userInfo: {
    flex: 1,
  },
  userEmail: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2C3E50',
    marginBottom: 4,
  },
  userMeta: {
    fontSize: 12,
    color: '#7F8C8D',
  },
  badge: {
    backgroundColor: '#4A90E2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#fff',
  },
  deleteButton: {
    padding: 8,
  },
});
