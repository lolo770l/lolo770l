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
  Platform
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { storage } from '@/src/utils/storage';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function AddPersonScreen() {
  const { location } = useLocalSearchParams<{ location: string }>();
  const router = useRouter();

  const [nombre, setNombre] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [otrosContacto, setOtrosContacto] = useState('');
  const [direccion, setDireccion] = useState('');
  const [mail, setMail] = useState('');
  const [referencia, setReferencia] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [tipoEntrega, setTipoEntrega] = useState('Caminando');
  const [saving, setSaving] = useState(false);

  const tipoOptions = ['Caminando', 'Tank', 'Pendiente'];

  const handleSave = async () => {
    if (!nombre.trim()) {
      Alert.alert('Error', 'El nombre es obligatorio');
      return;
    }

    setSaving(true);
    try {
      const email = await storage.getItem('user_email', '');
      
      const response = await fetch(
        `${EXPO_PUBLIC_BACKEND_URL}/api/persons/${encodeURIComponent(location)}/add`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authorization': email,
          },
          body: JSON.stringify({
            nombre,
            whatsapp,
            otros_contacto: otrosContacto,
            direccion,
            mail,
            referencia,
            observaciones,
            tipo_entrega: tipoEntrega,
          }),
        }
      );

      const data = await response.json();

      if (response.ok && data.success) {
        Alert.alert('Éxito', 'Persona agregada correctamente', [
          {
            text: 'OK',
            onPress: () => router.back(),
          },
        ]);
      } else {
        throw new Error(data.detail || 'Error al guardar');
      }
    } catch (error) {
      console.error('Error adding person:', error);
      Alert.alert('Error', 'No se pudo agregar la persona');
    } finally {
      setSaving(false);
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
        <Text style={styles.title}>Agregar Persona</Text>
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Información Básica</Text>
          
          <Text style={styles.inputLabel}>Nombre *</Text>
          <TextInput
            style={styles.input}
            placeholder="Nombre completo"
            placeholderTextColor="#95A5A6"
            value={nombre}
            onChangeText={setNombre}
          />

          <Text style={styles.inputLabel}>WhatsApp</Text>
          <TextInput
            style={styles.input}
            placeholder="+54 9 11 1234-5678"
            placeholderTextColor="#95A5A6"
            value={whatsapp}
            onChangeText={setWhatsapp}
            keyboardType="phone-pad"
          />

          <Text style={styles.inputLabel}>Otros Contactos</Text>
          <TextInput
            style={styles.input}
            placeholder="Otro teléfono o contacto"
            placeholderTextColor="#95A5A6"
            value={otrosContacto}
            onChangeText={setOtrosContacto}
          />

          <Text style={styles.inputLabel}>Dirección</Text>
          <TextInput
            style={styles.input}
            placeholder="Calle número, código postal, ciudad, provincia"
            placeholderTextColor="#95A5A6"
            value={direccion}
            onChangeText={setDireccion}
          />

          <Text style={styles.inputLabel}>Email</Text>
          <TextInput
            style={styles.input}
            placeholder="email@ejemplo.com"
            placeholderTextColor="#95A5A6"
            value={mail}
            onChangeText={setMail}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.inputLabel}>Referencia</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Información adicional, referencias..."
            placeholderTextColor="#95A5A6"
            value={referencia}
            onChangeText={setReferencia}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />

          <Text style={styles.inputLabel}>Observaciones</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Observaciones generales..."
            placeholderTextColor="#95A5A6"
            value={observaciones}
            onChangeText={setObservaciones}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />

          <Text style={styles.inputLabel}>Tipo de Entrega</Text>
          <View style={styles.buttonGroup}>
            {tipoOptions.map((tipo) => (
              <TouchableOpacity
                key={tipo}
                style={[
                  styles.optionButton,
                  tipoEntrega === tipo && styles.optionButtonActive
                ]}
                onPress={() => setTipoEntrega(tipo)}
              >
                <Text style={[
                  styles.optionButtonText,
                  tipoEntrega === tipo && styles.optionButtonTextActive
                ]}>
                  {tipo}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.saveButton, saving && styles.buttonDisabled]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color="#fff" />
                <Text style={styles.saveButtonText}>Guardar en Excel</Text>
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
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2C3E50',
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2C3E50',
    marginBottom: 8,
    marginTop: 8,
  },
  input: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#2C3E50',
    borderWidth: 1,
    borderColor: '#E1E8ED',
    marginBottom: 8,
  },
  textArea: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#2C3E50',
    borderWidth: 1,
    borderColor: '#E1E8ED',
    marginBottom: 8,
    minHeight: 80,
  },
  buttonGroup: {
    gap: 8,
    marginBottom: 16,
  },
  optionButton: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
    borderWidth: 2,
    borderColor: '#E1E8ED',
    alignItems: 'center',
  },
  optionButtonActive: {
    backgroundColor: '#4A90E2',
    borderColor: '#4A90E2',
  },
  optionButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2C3E50',
  },
  optionButtonTextActive: {
    color: '#fff',
  },
  saveButton: {
    backgroundColor: '#27AE60',
    borderRadius: 8,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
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
});
