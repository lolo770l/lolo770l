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
  Platform,
  Modal,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

// List of Argentine provinces
const ALL_PROVINCES = [
  'Buenos Aires', 'Córdoba', 'Santa Fe', 'Mendoza', 'Tucumán',
  'Entre Ríos', 'Salta', 'Chaco', 'Corrientes', 'Misiones',
  'Santiago Del Estero', 'San Juan', 'Jujuy', 'Río Negro',
  'Neuquén', 'Formosa', 'Chubut', 'San Luis', 'Catamarca',
  'La Rioja', 'La Pampa', 'Santa Cruz', 'Tierra Del Fuego'
];

interface User {
  email: string;
  added_by: string | null;
  created_at: string | null;
  provinces: string[];
}

export default function ManageUsersScreen() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [showProvincesModal, setShowProvincesModal] = useState(false);
  const [selectedProvinces, setSelectedProvinces] = useState<string[]>([]);
  const [savingProvinces, setSavingProvinces] = useState(false);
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
        body: JSON.stringify({ 
          email: newEmail.trim().toLowerCase(),
          provinces: []
        }),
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

  const openProvincesModal = (user: User) => {
    setSelectedUser(user);
    setSelectedProvinces(user.provinces || []);
    setShowProvincesModal(true);
  };

  const toggleProvince = (province: string) => {
    setSelectedProvinces(prev => {
      if (prev.includes(province)) {
        return prev.filter(p => p !== province);
      } else {
        return [...prev, province];
      }
    });
  };

  const saveProvinces = async () => {
    if (!selectedUser) return;
    
    setSavingProvinces(true);
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(`${EXPO_PUBLIC_BACKEND_URL}/api/users/provinces`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'authorization': email,
        },
        body: JSON.stringify({
          email: selectedUser.email,
          provinces: selectedProvinces,
        }),
      });

      const data = await response.json();

      if (data.success) {
        Alert.alert('Éxito', 'Provincias actualizadas');
        setShowProvincesModal(false);
        loadUsers();
      } else {
        Alert.alert('Error', data.message);
      }
    } catch (error) {
      console.error('Error saving provinces:', error);
      Alert.alert('Error', 'No se pudieron guardar las provincias');
    } finally {
      setSavingProvinces(false);
    }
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
                  <>
                    <Text style={styles.userMeta}>
                      Agregado por: {item.added_by}
                    </Text>
                    <View style={styles.provincesRow}>
                      <Ionicons name="location" size={14} color="#9B59B6" />
                      <Text style={styles.provincesText}>
                        {item.provinces && item.provinces.length > 0 
                          ? item.provinces.join(', ')
                          : 'Sin provincias asignadas'}
                      </Text>
                    </View>
                  </>
                )}
              </View>
              {item.added_by !== 'System' && (
                <View style={styles.userActions}>
                  <TouchableOpacity
                    onPress={() => openProvincesModal(item)}
                    style={styles.editButton}
                  >
                    <Ionicons name="map-outline" size={20} color="#9B59B6" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleRemoveUser(item.email)}
                    style={styles.deleteButton}
                  >
                    <Ionicons name="trash-outline" size={20} color="#E74C3C" />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        />
      </View>

      {/* Provinces Modal */}
      <Modal
        visible={showProvincesModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowProvincesModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Provincias Permitidas</Text>
              <TouchableOpacity onPress={() => setShowProvincesModal(false)}>
                <Ionicons name="close" size={24} color="#2C3E50" />
              </TouchableOpacity>
            </View>
            
            <Text style={styles.modalSubtitle}>
              Usuario: {selectedUser?.email}
            </Text>

            <ScrollView style={styles.provincesList}>
              {ALL_PROVINCES.map(province => (
                <TouchableOpacity
                  key={province}
                  style={[
                    styles.provinceItem,
                    selectedProvinces.includes(province) && styles.provinceItemSelected
                  ]}
                  onPress={() => toggleProvince(province)}
                >
                  <Ionicons 
                    name={selectedProvinces.includes(province) ? 'checkbox' : 'square-outline'} 
                    size={24} 
                    color={selectedProvinces.includes(province) ? '#27AE60' : '#7F8C8D'} 
                  />
                  <Text style={[
                    styles.provinceName,
                    selectedProvinces.includes(province) && styles.provinceNameSelected
                  ]}>
                    {province}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.selectAllButton}
                onPress={() => setSelectedProvinces(selectedProvinces.length === ALL_PROVINCES.length ? [] : [...ALL_PROVINCES])}
              >
                <Text style={styles.selectAllText}>
                  {selectedProvinces.length === ALL_PROVINCES.length ? 'Deseleccionar Todo' : 'Seleccionar Todo'}
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[styles.saveButton, savingProvinces && styles.buttonDisabled]}
                onPress={saveProvinces}
                disabled={savingProvinces}
              >
                {savingProvinces ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.saveButtonText}>Guardar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
  provincesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  provincesText: {
    fontSize: 11,
    color: '#9B59B6',
    flex: 1,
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
  userActions: {
    flexDirection: 'row',
    gap: 8,
  },
  editButton: {
    padding: 8,
  },
  deleteButton: {
    padding: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E1E8ED',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2C3E50',
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#7F8C8D',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  provincesList: {
    padding: 16,
  },
  provinceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#F8F9FA',
    gap: 12,
  },
  provinceItemSelected: {
    backgroundColor: '#E8F5E9',
  },
  provinceName: {
    fontSize: 15,
    color: '#2C3E50',
  },
  provinceNameSelected: {
    fontWeight: '600',
    color: '#27AE60',
  },
  modalFooter: {
    flexDirection: 'row',
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#E1E8ED',
  },
  selectAllButton: {
    flex: 1,
    padding: 14,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
  },
  selectAllText: {
    color: '#4A90E2',
    fontWeight: '600',
  },
  saveButton: {
    flex: 1,
    padding: 14,
    borderRadius: 8,
    backgroundColor: '#27AE60',
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
});
