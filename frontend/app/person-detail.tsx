import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Linking,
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

export default function PersonDetailScreen() {
  const { location, personData } = useLocalSearchParams<{ location: string; personData: string }>();
  const person: Person = JSON.parse(personData);
  const router = useRouter();

  // Before visit state
  const [antesContacto, setAntesContacto] = useState<boolean | null>(person.antes_contacto ?? null);
  const [antesNotas, setAntesNotas] = useState(person.antes_notas || '');
  const [savingBefore, setSavingBefore] = useState(false);

  // Auto-save when antes de ir changes
  React.useEffect(() => {
    if (antesContacto !== null) {
      autoSaveBeforeVisit();
    }
  }, [antesContacto, antesNotas]);

  // After visit state
  const [despuesEncontrado, setDespuesEncontrado] = useState<boolean | null>(person.despues_encontrado ?? null);
  const [despuesQueHizo, setDespuesQueHizo] = useState<{ [key: string]: number }>({});
  const [despuesQueHizoTexto, setDespuesQueHizoTexto] = useState('');
  const [despuesObservaciones, setDespuesObservaciones] = useState('');
  const [savingAfter, setSavingAfter] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);

  // Tipo de entrega state
  const [tipoEntrega, setTipoEntrega] = useState(person.tipo_entrega || 'Pendiente');
  const [savingTipo, setSavingTipo] = useState(false);
  const tipoOptions = ['Tank', 'Caminando', 'Pendiente'];

  const queHizoOptions = ['Tefilin', 'Vela', 'Mezuza', 'Ois', 'Kit', 'Dvar Tora', 'Actividad'];

  const incrementQueHizo = (option: string) => {
    const newQueHizo = { ...despuesQueHizo };
    newQueHizo[option] = (newQueHizo[option] || 0) + 1;
    setDespuesQueHizo(newQueHizo);
    setTimeout(() => autoSaveAfterVisit(newQueHizo, despuesQueHizoTexto), 1000);
  };

  const decrementQueHizo = (option: string) => {
    const newQueHizo = { ...despuesQueHizo };
    if (newQueHizo[option] && newQueHizo[option] > 0) {
      newQueHizo[option]--;
      if (newQueHizo[option] === 0) {
        delete newQueHizo[option];
      }
      setDespuesQueHizo(newQueHizo);
      setTimeout(() => autoSaveAfterVisit(newQueHizo, despuesQueHizoTexto), 1000);
    }
  };

  const handleSaveBeforeVisit = async () => {
    setSavingBefore(true);
    try {
      // Save to local storage only
      const beforeVisitKey = `before_visit_${location}_${person.row_index}`;
      await storage.setItem(beforeVisitKey, JSON.stringify({
        contacto: antesContacto,
        notas: antesNotas,
      }));
      
      Alert.alert('Éxito', 'Datos guardados localmente');
    } catch (error) {
      console.error('Error saving before visit:', error);
      Alert.alert('Error', 'No se pudieron guardar los datos');
    } finally {
      setSavingBefore(false);
    }
  };

  const autoSaveBeforeVisit = async () => {
    try {
      const beforeVisitKey = `before_visit_${location}_${person.row_index}`;
      await storage.setItem(beforeVisitKey, JSON.stringify({
        contacto: antesContacto,
        notas: antesNotas,
      }));
    } catch (error) {
      console.error('Error auto-saving before visit:', error);
    }
  };

  const autoSaveAfterVisit = async (queHizoDict?: { [key: string]: number }, queHizoText?: string) => {
    if (autoSaving || savingAfter) return;
    
    setAutoSaving(true);
    try {
      const email = await storage.getItem('user_email', '');
      
      // Convert dict to array format for backend
      const queHizoArray: string[] = [];
      const dict = queHizoDict || despuesQueHizo;
      Object.keys(dict).forEach(key => {
        const count = dict[key];
        for (let i = 0; i < count; i++) {
          queHizoArray.push(key);
        }
      });
      
      await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}/after-visit`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authorization': email,
          },
          body: JSON.stringify({
            row_index: person.row_index,
            encontrado: despuesEncontrado,
            que_hizo: queHizoArray,
            que_hizo_texto: queHizoText !== undefined ? queHizoText : despuesQueHizoTexto,
            observaciones: despuesObservaciones,
          }),
        }
      );
    } catch (error) {
      console.error('Error auto-saving after visit:', error);
    } finally {
      setAutoSaving(false);
    }
  };

  const handleSaveAfterVisit = async () => {
    setSavingAfter(true);
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}/after-visit`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authorization': email,
          },
          body: JSON.stringify({
            row_index: person.row_index,
            encontrado: despuesEncontrado,
            que_hizo: despuesQueHizo,
            observaciones: despuesObservaciones,
          }),
        }
      );

      const data = await response.json();

      if (response.ok && data.success) {
        Alert.alert('Éxito', 'Datos guardados en Google Sheets', [
          {
            text: 'OK',
            onPress: () => router.back(),
          },
        ]);
      } else {
        throw new Error(data.detail || 'Error al guardar');
      }
    } catch (error) {
      console.error('Error saving after visit:', error);
      Alert.alert('Error', 'No se pudieron guardar los datos');
    } finally {
      setSavingAfter(false);
    }
  };

  const openWhatsApp = () => {
    if (person.whatsapp) {
      const phone = person.whatsapp.replace(/[^0-9]/g, '');
      Linking.openURL(`whatsapp://send?phone=${phone}`);
    }
  };

  const openMaps = () => {
    if (!person.direccion || !person.direccion.trim()) return;

    const encodedAddress = encodeURIComponent(person.direccion);
    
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

  const handleChangeTipoEntrega = async (newTipo: string) => {
    if (newTipo === tipoEntrega) return;
    
    setSavingTipo(true);
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}/update-tipo`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authorization': email,
          },
          body: JSON.stringify({
            row_index: person.row_index,
            tipo_entrega: newTipo,
          }),
        }
      );

      const data = await response.json();

      if (response.ok && data.success) {
        setTipoEntrega(newTipo);
      } else {
        throw new Error(data.detail || 'Error al actualizar');
      }
    } catch (error) {
      console.error('Error updating tipo entrega:', error);
      Alert.alert('Error', 'No se pudo actualizar el tipo de entrega');
    } finally {
      setSavingTipo(false);
    }
  };

  const getTipoIcon = (tipo: string) => {
    switch (tipo) {
      case 'Tank':
        return 'car';
      case 'Caminando':
        return 'walk';
      case 'Pendiente':
        return 'time';
      default:
        return 'help-circle';
    }
  };

  const getTipoColor = (tipo: string) => {
    switch (tipo) {
      case 'Tank':
        return '#4A90E2';
      case 'Caminando':
        return '#27AE60';
      case 'Pendiente':
        return '#F39C12';
      default:
        return '#7F8C8D';
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#2C3E50" />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>
          {person.nombre}
        </Text>
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Basic Info Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Información Personal</Text>
          
          <View style={styles.infoRow}>
            <Ionicons name="person" size={20} color="#4A90E2" />
            <Text style={styles.infoLabel}>Nombre:</Text>
            <Text style={styles.infoValue}>{person.nombre}</Text>
          </View>

          {person.whatsapp && (
            <TouchableOpacity style={styles.infoRow} onPress={openWhatsApp}>
              <Ionicons name="logo-whatsapp" size={20} color="#25D366" />
              <Text style={styles.infoLabel}>WhatsApp:</Text>
              <Text style={[styles.infoValue, styles.linkText]}>{person.whatsapp}</Text>
            </TouchableOpacity>
          )}

          {person.otros_contacto && (
            <View style={styles.infoRow}>
              <Ionicons name="call" size={20} color="#4A90E2" />
              <Text style={styles.infoLabel}>Otros:</Text>
              <Text style={styles.infoValue}>{person.otros_contacto}</Text>
            </View>
          )}

          {person.direccion && person.direccion.trim() && (
            <TouchableOpacity style={styles.infoRow} onPress={openMaps}>
              <Ionicons name="location" size={20} color="#E74C3C" />
              <Text style={styles.infoLabel}>Dirección:</Text>
              <Text style={[styles.infoValue, styles.linkText]}>
                {person.direccion}
              </Text>
            </TouchableOpacity>
          )}

          {person.direccion_secundaria && person.direccion_secundaria.trim() && (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={20} color="#E74C3C" />
              <Text style={styles.infoLabel}>Dir. Secundaria:</Text>
              <Text style={styles.infoValue}>
                {person.direccion_secundaria}
              </Text>
            </View>
          )}

          {person.mail && (
            <View style={styles.infoRow}>
              <Ionicons name="mail" size={20} color="#4A90E2" />
              <Text style={styles.infoLabel}>Email:</Text>
              <Text style={styles.infoValue}>{person.mail}</Text>
            </View>
          )}

          {person.referencia && (
            <View style={styles.infoRow}>
              <Ionicons name="bookmark" size={20} color="#4A90E2" />
              <Text style={styles.infoLabel}>Referencia:</Text>
              <Text style={styles.infoValue}>{person.referencia}</Text>
            </View>
          )}

          {person.observaciones && (
            <View style={styles.infoRow}>
              <Ionicons name="document-text" size={20} color="#4A90E2" />
              <Text style={styles.infoLabel}>Observaciones:</Text>
              <Text style={styles.infoValue}>{person.observaciones}</Text>
            </View>
          )}

          {/* Tipo de Entrega Selector */}
          <View style={styles.tipoSection}>
            <Text style={styles.tipoLabel}>
              <Ionicons name="cube" size={16} color="#4A90E2" /> Tipo de Visita:
            </Text>
            <View style={styles.tipoButtonsRow}>
              {tipoOptions.map((tipo) => (
                <TouchableOpacity
                  key={tipo}
                  style={[
                    styles.tipoButton,
                    tipoEntrega === tipo && { backgroundColor: getTipoColor(tipo) }
                  ]}
                  onPress={() => handleChangeTipoEntrega(tipo)}
                  disabled={savingTipo}
                >
                  <Ionicons
                    name={getTipoIcon(tipo) as any}
                    size={18}
                    color={tipoEntrega === tipo ? '#fff' : getTipoColor(tipo)}
                  />
                  <Text style={[
                    styles.tipoButtonText,
                    tipoEntrega === tipo && styles.tipoButtonTextActive
                  ]}>
                    {tipo}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {savingTipo && (
              <View style={styles.savingTipoIndicator}>
                <ActivityIndicator size="small" color="#4A90E2" />
                <Text style={styles.savingTipoText}>Guardando...</Text>
              </View>
            )}
          </View>
        </View>

        {/* Before Visit Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Antes de Ir</Text>
            {antesContacto !== null && (
              <TouchableOpacity
                onPress={() => {
                  setAntesContacto(null);
                  setAntesNotas('');
                  // Delete from storage
                  const beforeVisitKey = `before_visit_${location}_${person.row_index}`;
                  storage.removeItem(beforeVisitKey);
                }}
                style={styles.resetButton}
              >
                <Ionicons name="refresh" size={20} color="#E74C3C" />
                <Text style={styles.resetButtonText}>Reiniciar</Text>
              </TouchableOpacity>
            )}
          </View>
          
          <Text style={styles.inputLabel}>Estado de contacto:</Text>
          <View style={styles.buttonGroup}>
            <TouchableOpacity
              style={[
                styles.optionButton,
                antesContacto === true && styles.optionButtonActiveGreen
              ]}
              onPress={() => setAntesContacto(true)}
            >
              <Ionicons
                name="checkmark-circle"
                size={20}
                color={antesContacto === true ? '#fff' : '#27AE60'}
              />
              <Text style={[
                styles.optionButtonText,
                antesContacto === true && styles.optionButtonTextActive
              ]}>
                Se pudo contactar
              </Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[
                styles.optionButton,
                antesContacto === false && styles.optionButtonActiveRed
              ]}
              onPress={() => setAntesContacto(false)}
            >
              <Ionicons
                name="close-circle"
                size={20}
                color={antesContacto === false ? '#fff' : '#E74C3C'}
              />
              <Text style={[
                styles.optionButtonText,
                antesContacto === false && styles.optionButtonTextActive
              ]}>
                No se pudo contactar
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.inputLabel}>Notas:</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Anota cualquier detalle..."
            placeholderTextColor="#95A5A6"
            value={antesNotas}
            onChangeText={setAntesNotas}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />

          <TouchableOpacity
            style={[styles.saveButton, savingBefore && styles.buttonDisabled]}
            onPress={handleSaveBeforeVisit}
            disabled={savingBefore}
          >
            {savingBefore ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="save" size={20} color="#fff" />
                <Text style={styles.saveButtonText}>Guardar (Local)</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* After Visit Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Después de Ir</Text>
          
          <Text style={styles.inputLabel}>¿Se encontró a la persona?</Text>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[
                styles.radioButton,
                despuesEncontrado === true && styles.radioButtonGreen
              ]}
              onPress={() => {
                setDespuesEncontrado(true);
                setTimeout(() => autoSaveAfterVisit(), 1000);
              }}
            >
              <Text style={[
                styles.radioButtonText,
                despuesEncontrado === true && styles.radioButtonTextActive
              ]}>
                Se encontró
              </Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[
                styles.radioButton,
                despuesEncontrado === false && styles.radioButtonRed
              ]}
              onPress={() => {
                setDespuesEncontrado(false);
                setTimeout(() => autoSaveAfterVisit(), 1000);
              }}
            >
              <Text style={[
                styles.radioButtonText,
                despuesEncontrado === false && styles.radioButtonTextActive
              ]}>
                No se encontró
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.inputLabel}>¿Qué se hizo?</Text>
          <View style={styles.queHizoGrid}>
            {queHizoOptions.map((option) => {
              const count = despuesQueHizo[option] || 0;
              const isSelected = count > 0;
              
              return (
                <View key={option} style={styles.queHizoItem}>
                  <TouchableOpacity
                    style={[
                      styles.queHizoButton,
                      isSelected && styles.queHizoButtonActive
                    ]}
                    onPress={() => incrementQueHizo(option)}
                  >
                    <Text style={[
                      styles.queHizoButtonText,
                      isSelected && styles.queHizoButtonTextActive
                    ]}>
                      {option}
                    </Text>
                  </TouchableOpacity>
                  
                  {isSelected && (
                    <View style={styles.counterControls}>
                      <TouchableOpacity
                        style={styles.counterButton}
                        onPress={() => decrementQueHizo(option)}
                      >
                        <Ionicons name="remove" size={16} color="#fff" />
                      </TouchableOpacity>
                      
                      <Text style={styles.counterText}>{count}</Text>
                      
                      <TouchableOpacity
                        style={styles.counterButton}
                        onPress={() => incrementQueHizo(option)}
                      >
                        <Ionicons name="add" size={16} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          <Text style={styles.inputLabel}>Otros (escribe libremente):</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Escribe cualquier otro detalle..."
            placeholderTextColor="#95A5A6"
            value={despuesQueHizoTexto}
            onChangeText={(text) => {
              setDespuesQueHizoTexto(text);
              setTimeout(() => autoSaveAfterVisit(despuesQueHizo, text), 1500);
            }}
            multiline
            numberOfLines={2}
            textAlignVertical="top"
          />

          <Text style={styles.inputLabel}>Observaciones:</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Observaciones adicionales..."
            placeholderTextColor="#95A5A6"
            value={despuesObservaciones}
            onChangeText={(text) => {
              setDespuesObservaciones(text);
              setTimeout(() => autoSaveAfterVisit(despuesQueHizo, despuesQueHizoTexto), 1500);
            }}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />

          {autoSaving && (
            <View style={styles.autoSaveIndicator}>
              <ActivityIndicator size="small" color="#4A90E2" />
              <Text style={styles.autoSaveText}>Guardando automáticamente...</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.saveButton, styles.saveButtonSuccess, savingAfter && styles.buttonDisabled]}
            onPress={handleSaveAfterVisit}
            disabled={savingAfter}
          >
            {savingAfter ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color="#fff" />
                <Text style={styles.saveButtonText}>Guardar Ahora (opcional)</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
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
    flex: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2C3E50',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  section: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2C3E50',
  },
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 6,
    paddingHorizontal: 10,
    backgroundColor: '#FFF5F5',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E74C3C',
  },
  resetButtonText: {
    marginLeft: 4,
    fontSize: 13,
    color: '#E74C3C',
    fontWeight: '600',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  infoLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#7F8C8D',
    marginLeft: 8,
    minWidth: 100,
  },
  infoValue: {
    flex: 1,
    fontSize: 14,
    color: '#2C3E50',
  },
  linkText: {
    color: '#4A90E2',
    textDecorationLine: 'underline',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  checkboxLabel: {
    fontSize: 16,
    color: '#2C3E50',
    marginLeft: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  radioButton: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 14,
    borderWidth: 2,
    borderColor: '#E1E8ED',
    alignItems: 'center',
  },
  radioButtonGreen: {
    backgroundColor: '#27AE60',
    borderColor: '#27AE60',
  },
  radioButtonRed: {
    backgroundColor: '#E74C3C',
    borderColor: '#E74C3C',
  },
  radioButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2C3E50',
  },
  radioButtonTextActive: {
    color: '#fff',
  },
  queHizoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  queHizoItem: {
    alignItems: 'center',
  },
  queHizoButton: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderColor: '#E1E8ED',
  },
  queHizoButtonActive: {
    backgroundColor: '#4A90E2',
    borderColor: '#4A90E2',
  },
  queHizoButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2C3E50',
  },
  queHizoButtonTextActive: {
    color: '#fff',
  },
  counterControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  counterButton: {
    backgroundColor: '#4A90E2',
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#4A90E2',
    minWidth: 24,
    textAlign: 'center',
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2C3E50',
    marginBottom: 8,
    marginTop: 8,
  },
  buttonGroup: {
    gap: 12,
    marginBottom: 16,
  },
  optionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 14,
    borderWidth: 2,
    borderColor: '#E1E8ED',
    gap: 10,
  },
  optionButtonActiveGreen: {
    backgroundColor: '#27AE60',
    borderColor: '#27AE60',
  },
  optionButtonActiveRed: {
    backgroundColor: '#E74C3C',
    borderColor: '#E74C3C',
  },
  optionButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2C3E50',
  },
  optionButtonTextActive: {
    color: '#fff',
  },
  textArea: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#2C3E50',
    borderWidth: 1,
    borderColor: '#E1E8ED',
    marginBottom: 16,
    minHeight: 100,
  },
  saveButton: {
    backgroundColor: '#4A90E2',
    borderRadius: 8,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonSuccess: {
    backgroundColor: '#27AE60',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  autoSaveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    marginTop: 8,
  },
  autoSaveText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#4A90E2',
    fontStyle: 'italic',
  },
  tipoSection: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#E1E8ED',
  },
  tipoLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2C3E50',
    marginBottom: 12,
  },
  tipoButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tipoButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 2,
    borderColor: '#E1E8ED',
  },
  tipoButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2C3E50',
  },
  tipoButtonTextActive: {
    color: '#fff',
  },
  savingTipoIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  savingTipoText: {
    marginLeft: 6,
    fontSize: 12,
    color: '#4A90E2',
    fontStyle: 'italic',
  },
});
