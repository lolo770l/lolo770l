from fastapi import FastAPI, APIRouter, HTTPException, Header
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import gspread
from oauth2client.service_account import ServiceAccountCredentials
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
import asyncio
from datetime import datetime
import httpx

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Google Sheets setup
scope = ['https://spreadsheets.google.com/feeds', 'https://www.googleapis.com/auth/drive']
creds = ServiceAccountCredentials.from_json_keyfile_name(ROOT_DIR / 'google_credentials.json', scope)
gc = gspread.authorize(creds)

# Super admin emails (can manage other users)
SUPER_ADMIN_EMAILS = ['lior.duek15@gmail.com', 'mitzvatankargentina@gmail.com']

# Location to Sheet ID mapping
LOCATIONS = {
    'Zarate': '1Mwx_h3acbRt3MvqNCMSHZn91BrpS8gAwImd0-L2tMJ8'
}

CURRENT_ROUND = '5786'

# Create the main app
app = FastAPI()
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Models
class AuthRequest(BaseModel):
    email: str

class AuthResponse(BaseModel):
    success: bool
    message: str
    email: Optional[str] = None
    is_super_admin: Optional[bool] = False

class AddUserRequest(BaseModel):
    email: str
    provinces: List[str] = []  # List of allowed provinces

class UserListResponse(BaseModel):
    email: str
    added_by: Optional[str] = None
    created_at: Optional[str] = None
    provinces: List[str] = []  # List of allowed provinces

class UpdateUserProvincesRequest(BaseModel):
    email: str
    provinces: List[str]

class LocationInfo(BaseModel):
    name: str
    sheet_id: str
    province: Optional[str] = "Sin Provincia"

class PersonData(BaseModel):
    row_index: int
    nombre: str
    whatsapp: str
    otros_contacto: str
    direccion: str
    direccion_secundaria: Optional[str] = None
    mail: str
    referencia: str
    observaciones: str
    tipo_entrega: str
    antes_contacto: Optional[bool] = None
    antes_notas: Optional[str] = None
    despues_encontrado: Optional[bool] = None
    despues_que_hizo: Optional[str] = None

class UpdateBeforeVisit(BaseModel):
    row_index: int
    contacto: bool
    notas: str

class UpdateAfterVisit(BaseModel):
    row_index: int
    encontrado: Optional[bool] = None
    que_hizo: List[str]  # Items list
    que_hizo_texto: str  # Free text
    observaciones: str

class UpdateTipoEntrega(BaseModel):
    row_index: int
    tipo_entrega: str

class ExPersonData(BaseModel):
    row_index: int
    nombre: str
    info: Optional[str] = None
    telefono: Optional[str] = None
    direccion: Optional[str] = None
    observaciones: Optional[str] = None

class AddPersonRequest(BaseModel):
    nombre: str
    whatsapp: str
    otros_contacto: str
    direccion: str
    mail: str
    referencia: str
    observaciones: str
    tipo_entrega: str

# Retry decorator for Google Sheets API calls
@retry(
    reraise=True,
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    retry=retry_if_exception_type(gspread.exceptions.APIError)
)
def safe_sheet_operation(func, *args, **kwargs):
    try:
        return func(*args, **kwargs)
    except gspread.exceptions.APIError as e:
        if hasattr(e, 'response') and hasattr(e.response, 'status_code') and e.response.status_code == 429:
            logger.warning("Rate limit hit, retrying...")
            raise
        logger.error(f"Google Sheets API error: {str(e)}")
        raise HTTPException(status_code=500, detail="Error accessing Google Sheets")

# Auth middleware
async def verify_email(authorization: str = Header(None)):
    if not authorization:
        raise HTTPException(status_code=401, detail="Email required")
    
    # Check if user is in super admins
    if authorization in SUPER_ADMIN_EMAILS:
        return authorization
    
    # Check if user is in database
    user = await db.authorized_users.find_one({"email": authorization})
    if user:
        return authorization
    
    raise HTTPException(status_code=403, detail="Unauthorized email")

async def verify_super_admin(authorization: str = Header(None)):
    if not authorization:
        raise HTTPException(status_code=401, detail="Email required")
    if authorization not in SUPER_ADMIN_EMAILS:
        raise HTTPException(status_code=403, detail="Only super admins can perform this action")
    return authorization

# Routes
@api_router.post("/auth/login", response_model=AuthResponse)
async def login(auth_req: AuthRequest):
    """Verify if email is authorized"""
    email = auth_req.email.lower().strip()
    
    # Check if super admin
    if email in SUPER_ADMIN_EMAILS:
        return AuthResponse(
            success=True,
            message="Acceso autorizado",
            email=email,
            is_super_admin=True
        )
    
    # Check if in database
    user = await db.authorized_users.find_one({"email": email})
    if user:
        return AuthResponse(
            success=True,
            message="Acceso autorizado",
            email=email,
            is_super_admin=False
        )
    
    return AuthResponse(
        success=False,
        message="Email no autorizado. Contacta al administrador."
    )

@api_router.get("/locations", response_model=List[LocationInfo])
async def get_locations(email: str = Header(None, alias="authorization")):
    """Get list of available locations grouped by province"""
    await verify_email(email)
    
    locations_list = []
    for name, sheet_id in LOCATIONS.items():
        # Analyze province by reading addresses
        try:
            def get_province():
                sheet = gc.open_by_key(sheet_id).sheet1
                all_values = safe_sheet_operation(sheet.get_all_values)
                
                if len(all_values) < 2:
                    return "Sin Provincia"
                
                # Find direccion column
                headers = all_values[0]
                direccion_col = None
                for i, header in enumerate(headers):
                    if 'direccion primaria' in str(header).lower():
                        direccion_col = i
                        break
                
                if not direccion_col:
                    return "Sin Provincia"
                
                # Count provinces in addresses
                province_counts = {}
                provinces = ['buenos aires', 'córdoba', 'santa fe', 'mendoza', 'tucumán', 
                           'entre ríos', 'salta', 'chaco', 'corrientes', 'misiones', 
                           'santiago del estero', 'san juan', 'jujuy', 'río negro', 
                           'neuquén', 'formosa', 'chubut', 'san luis', 'catamarca', 
                           'la rioja', 'la pampa', 'santa cruz', 'tierra del fuego']
                
                for row in all_values[1:]:
                    if len(row) > direccion_col:
                        direccion = str(row[direccion_col]).lower()
                        for province in provinces:
                            if province in direccion:
                                province_counts[province] = province_counts.get(province, 0) + 1
                
                # Return most common province
                if province_counts:
                    most_common = max(province_counts, key=province_counts.get)
                    return most_common.title()
                
                return "Sin Provincia"
            
            province = await asyncio.to_thread(get_province)
        except Exception as e:
            logger.error(f"Error analyzing province for {name}: {str(e)}")
            province = "Sin Provincia"
        
        locations_list.append({
            "name": name,
            "sheet_id": sheet_id,
            "province": province
        })
    
    return locations_list

@api_router.get("/users", response_model=List[UserListResponse])
async def get_users(email: str = Header(None, alias="authorization")):
    """Get list of authorized users (super admin only)"""
    await verify_super_admin(email)
    
    # Get users from database
    users = await db.authorized_users.find().to_list(1000)
    
    # Add super admins to the list
    result = []
    for admin_email in SUPER_ADMIN_EMAILS:
        result.append(UserListResponse(
            email=admin_email,
            added_by="System",
            created_at="N/A"
        ))
    
    # Add database users
    for user in users:
        result.append(UserListResponse(
            email=user.get("email"),
            added_by=user.get("added_by", "Unknown"),
            created_at=user.get("created_at", "Unknown"),
            provinces=user.get("provinces", [])
        ))
    
    return result

@api_router.post("/users/add")
async def add_user(
    user_req: AddUserRequest,
    email: str = Header(None, alias="authorization")
):
    """Add a new authorized user (super admin only)"""
    await verify_super_admin(email)
    
    new_email = user_req.email.lower().strip()
    
    # Check if already exists
    if new_email in SUPER_ADMIN_EMAILS:
        return {"success": False, "message": "Este email ya es super administrador"}
    
    existing = await db.authorized_users.find_one({"email": new_email})
    if existing:
        return {"success": False, "message": "Este email ya está autorizado"}
    
    # Add to database with provinces
    await db.authorized_users.insert_one({
        "email": new_email,
        "added_by": email,
        "created_at": datetime.utcnow().isoformat(),
        "provinces": user_req.provinces
    })
    
    return {"success": True, "message": f"Usuario {new_email} agregado correctamente"}

@api_router.put("/users/provinces")
async def update_user_provinces(
    update_req: UpdateUserProvincesRequest,
    email: str = Header(None, alias="authorization")
):
    """Update allowed provinces for a user (super admin only)"""
    await verify_super_admin(email)
    
    user_email = update_req.email.lower().strip()
    
    # Cannot modify super admins
    if user_email in SUPER_ADMIN_EMAILS:
        return {"success": False, "message": "Los super administradores tienen acceso a todo"}
    
    # Update in database
    result = await db.authorized_users.update_one(
        {"email": user_email},
        {"$set": {"provinces": update_req.provinces}}
    )
    
    if result.modified_count > 0 or result.matched_count > 0:
        return {"success": True, "message": f"Provincias actualizadas para {user_email}"}
    else:
        return {"success": False, "message": "Usuario no encontrado"}

@api_router.get("/users/my-provinces")
async def get_my_provinces(email: str = Header(None, alias="authorization")):
    """Get provinces allowed for the current user"""
    await verify_email(email)
    
    email_lower = email.lower().strip()
    
    # Super admins have access to all
    if email_lower in [e.lower() for e in SUPER_ADMIN_EMAILS]:
        return {"provinces": ["*"], "is_super_admin": True}
    
    # Get user provinces from database
    user = await db.authorized_users.find_one({"email": email_lower})
    if user:
        return {"provinces": user.get("provinces", []), "is_super_admin": False}
    
    return {"provinces": [], "is_super_admin": False}

@api_router.delete("/users/{user_email}")
async def remove_user(
    user_email: str,
    email: str = Header(None, alias="authorization")
):
    """Remove an authorized user (super admin only)"""
    await verify_super_admin(email)
    
    user_email = user_email.lower().strip()
    
    # Cannot remove super admins
    if user_email in SUPER_ADMIN_EMAILS:
        return {"success": False, "message": "No se puede eliminar un super administrador"}
    
    # Remove from database
    result = await db.authorized_users.delete_one({"email": user_email})
    
    if result.deleted_count > 0:
        return {"success": True, "message": f"Usuario {user_email} eliminado correctamente"}
    else:
        return {"success": False, "message": "Usuario no encontrado"}

@api_router.get("/persons/{location_name}", response_model=List[PersonData])
async def get_persons(location_name: str, email: str = Header(None, alias="authorization")):
    """Get all persons from a specific location sheet"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        # Run in thread pool to avoid blocking
        def get_sheet_data():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            return safe_sheet_operation(sheet.get_all_values)
        
        all_values = await asyncio.to_thread(get_sheet_data)
        
        if len(all_values) < 2:
            return []
        
        # Parse header to find column indices
        headers = all_values[0]
        
        # Log headers for debugging
        logger.info(f"Sheet headers: {headers}")
        
        # Dynamically find column indices based on header names
        base_cols = {}
        for i, header in enumerate(headers):
            header_lower = str(header).lower().strip()
            if header_lower == 'nombre':
                base_cols['nombre'] = i
            elif 'whatsapp' in header_lower:
                base_cols['whatsapp'] = i
            elif 'otros' in header_lower:
                base_cols['otros'] = i
            elif 'direccion primaria' in header_lower or (header_lower == 'direccion primaria'):
                base_cols['direccion'] = i
            elif 'direccion secundaria' in header_lower or (header_lower == 'direccion secundaria'):
                base_cols['direccion_secundaria'] = i
            elif header_lower == 'email' or 'mail' in header_lower:
                base_cols['mail'] = i
            elif header_lower == 'referencia':
                base_cols['referencia'] = i
            elif 'obsevacion' in header_lower or 'observacion' in header_lower:
                base_cols['observaciones'] = i
            elif 'tipo' in header_lower and 'visita' in header_lower:
                base_cols['tipo_entrega'] = i
        
        # Set defaults if not found
        if 'nombre' not in base_cols:
            base_cols['nombre'] = 1
        if 'whatsapp' not in base_cols:
            base_cols['whatsapp'] = 2
        if 'otros' not in base_cols:
            base_cols['otros'] = 3
        if 'direccion' not in base_cols:
            base_cols['direccion'] = 4
        if 'mail' not in base_cols:
            base_cols['mail'] = 5
        if 'referencia' not in base_cols:
            base_cols['referencia'] = 6
        if 'observaciones' not in base_cols:
            base_cols['observaciones'] = 7
        if 'tipo_entrega' not in base_cols:
            base_cols['tipo_entrega'] = 8
        
        logger.info(f"Column mapping: {base_cols}")
        
        # Find the column index for current round (5786)
        round_col_index = None
        for i, header in enumerate(headers):
            if CURRENT_ROUND in str(header):
                round_col_index = i
                break
        
        persons = []
        for idx, row in enumerate(all_values[1:], start=2):  # Start from row 2 (1-indexed)
            # Ensure row has enough columns
            while len(row) < max(base_cols.values()) + 2:
                row.append('')
            
            # Get current round data
            round_data = row[round_col_index] if round_col_index and len(row) > round_col_index else ''
            
            # Parse round data - Format: "Encontrado/No encontrado - items - texto"
            despues_encontrado = None
            despues_que_hizo = None
            
            if round_data and round_data.strip():
                # Parse encontrado status
                if 'No encontrado' in round_data:
                    despues_encontrado = False
                elif 'Encontrado' in round_data:
                    despues_encontrado = True
                
                # Store the full string for display (minus the encontrado part)
                despues_que_hizo = round_data
            
            person = PersonData(
                row_index=idx,
                nombre=row[base_cols['nombre']],
                whatsapp=row[base_cols['whatsapp']],
                otros_contacto=row[base_cols['otros']],
                direccion=row[base_cols['direccion']],
                direccion_secundaria=row[base_cols['direccion_secundaria']] if 'direccion_secundaria' in base_cols and len(row) > base_cols['direccion_secundaria'] else None,
                mail=row[base_cols['mail']],
                referencia=row[base_cols['referencia']],
                observaciones=row[base_cols['observaciones']],
                tipo_entrega=row[base_cols['tipo_entrega']],
                antes_contacto=None,  # Will be loaded from local storage on frontend
                antes_notas=None,
                despues_encontrado=despues_encontrado,
                despues_que_hizo=despues_que_hizo
            )
            persons.append(person)
        
        return persons
    
    except Exception as e:
        logger.error(f"Error fetching persons: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/persons/{location_name}/coordinates")
async def get_persons_with_coordinates(
    location_name: str, 
    tipo: str = None,
    email: str = Header(None, alias="authorization")
):
    """Get persons with geocoded coordinates (cached in MongoDB)"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        # First get persons from Google Sheets
        persons = await get_persons(location_name, email)
        
        # Filter by tipo if specified
        if tipo:
            tipo_lower = tipo.lower().strip()
            persons = [p for p in persons if p.tipo_entrega.lower().strip() == tipo_lower]
        
        # Get cached coordinates from MongoDB
        cache_collection = db.geocode_cache
        
        results = []
        addresses_to_geocode = []
        
        for person in persons:
            if not person.direccion or not person.direccion.strip():
                continue
            
            # Check cache
            cached = await cache_collection.find_one({"address": person.direccion})
            
            if cached and cached.get("lat") and cached.get("lng"):
                results.append({
                    "row_index": person.row_index,
                    "nombre": person.nombre,
                    "direccion": person.direccion,
                    "whatsapp": person.whatsapp,
                    "tipo_entrega": person.tipo_entrega,
                    "lat": cached["lat"],
                    "lng": cached["lng"]
                })
            else:
                addresses_to_geocode.append(person)
        
        # Geocode missing addresses (limit to avoid timeout)
        async with httpx.AsyncClient() as client:
            for person in addresses_to_geocode[:10]:  # Limit per request
                try:
                    # Clean address: remove postal codes like R8332
                    import re
                    clean_address = person.direccion
                    clean_address = re.sub(r'[A-Z]\d{4}', '', clean_address)  # Remove codes like R8332
                    clean_address = re.sub(r'\s+', ' ', clean_address).strip()  # Clean spaces
                    clean_address = clean_address.replace('Gral.', 'General')
                    
                    address = f"{clean_address}, Argentina"
                    logger.info(f"Geocoding: {address}")
                    
                    response = await client.get(
                        "https://nominatim.openstreetmap.org/search",
                        params={"format": "json", "q": address, "limit": 1},
                        headers={"User-Agent": "MitzvaTankApp/1.0"},
                        timeout=10.0
                    )
                    
                    if response.status_code == 200:
                        data = response.json()
                        if data and len(data) > 0:
                            lat = float(data[0]["lat"])
                            lng = float(data[0]["lon"])
                            
                            # Save to cache
                            await cache_collection.update_one(
                                {"address": person.direccion},
                                {"$set": {"address": person.direccion, "lat": lat, "lng": lng, "updated_at": datetime.utcnow().isoformat()}},
                                upsert=True
                            )
                            
                            results.append({
                                "row_index": person.row_index,
                                "nombre": person.nombre,
                                "direccion": person.direccion,
                                "whatsapp": person.whatsapp,
                                "tipo_entrega": person.tipo_entrega,
                                "lat": lat,
                                "lng": lng
                            })
                            logger.info(f"Geocoded {person.nombre}: {lat}, {lng}")
                        else:
                            logger.warning(f"No results for: {address}")
                    
                    # Respect rate limit
                    await asyncio.sleep(1.1)
                    
                except Exception as e:
                    logger.error(f"Error geocoding {person.direccion}: {e}")
        
        return {
            "persons": results,
            "total": len(persons),
            "geocoded": len(results),
            "pending": len(addresses_to_geocode) - min(10, len(addresses_to_geocode))
        }
    
    except Exception as e:
        logger.error(f"Error getting coordinates: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/ex/{location_name}", response_model=List[ExPersonData])
async def get_ex_persons(location_name: str, email: str = Header(None, alias="authorization")):
    """Get all persons from the 'ex' sheet (second sheet) of a location"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def get_ex_sheet_data():
            spreadsheet = gc.open_by_key(LOCATIONS[location_name])
            # Get the second sheet (index 1) or sheet named 'ex'
            try:
                ex_sheet = spreadsheet.worksheet('ex')
            except gspread.exceptions.WorksheetNotFound:
                # Try to get by index
                worksheets = spreadsheet.worksheets()
                if len(worksheets) > 1:
                    ex_sheet = worksheets[1]
                else:
                    return []
            
            return safe_sheet_operation(ex_sheet.get_all_values)
        
        all_values = await asyncio.to_thread(get_ex_sheet_data)
        
        if not all_values or len(all_values) < 2:
            return []
        
        headers = all_values[0]
        logger.info(f"Ex sheet headers: {headers}")
        
        # Find column indices dynamically
        cols = {}
        for i, header in enumerate(headers):
            header_lower = str(header).lower().strip()
            if 'nombre' in header_lower:
                cols['nombre'] = i
            elif 'telefono' in header_lower or 'tel' in header_lower or 'whatsapp' in header_lower:
                cols['telefono'] = i
            elif 'direccion' in header_lower:
                cols['direccion'] = i
            elif 'observacion' in header_lower or 'info' in header_lower or 'nota' in header_lower:
                cols['observaciones'] = i
        
        # Set defaults
        if 'nombre' not in cols:
            cols['nombre'] = 0
        
        ex_persons = []
        for idx, row in enumerate(all_values[1:], start=2):
            if not row or len(row) == 0:
                continue
            
            # Get nombre - skip if empty
            nombre = row[cols['nombre']] if len(row) > cols['nombre'] else ''
            if not nombre.strip():
                continue
            
            # Build info string from all available columns
            info_parts = []
            for i, value in enumerate(row):
                if i != cols['nombre'] and value and value.strip():
                    header_name = headers[i] if i < len(headers) else f'Col{i}'
                    info_parts.append(f"{header_name}: {value}")
            
            ex_person = ExPersonData(
                row_index=idx,
                nombre=nombre,
                info=" | ".join(info_parts) if info_parts else None,
                telefono=row[cols.get('telefono', -1)] if 'telefono' in cols and len(row) > cols['telefono'] else None,
                direccion=row[cols.get('direccion', -1)] if 'direccion' in cols and len(row) > cols['direccion'] else None,
                observaciones=row[cols.get('observaciones', -1)] if 'observaciones' in cols and len(row) > cols['observaciones'] else None,
            )
            ex_persons.append(ex_person)
        
        return ex_persons
    
    except Exception as e:
        logger.error(f"Error fetching ex persons: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/after-visit")
async def update_after_visit(
    location_name: str,
    update: UpdateAfterVisit,
    email: str = Header(None, alias="authorization")
):
    """Update 'after visit' data for a person"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def update_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get current data
            headers = safe_sheet_operation(sheet.row_values, 1)
            round_col_index = None
            observaciones_col_index = None
            
            for i, header in enumerate(headers, start=1):
                if CURRENT_ROUND in str(header):
                    round_col_index = i
                if 'observacion' in str(header).lower():
                    observaciones_col_index = i
            
            if not round_col_index:
                raise ValueError(f"Column for round {CURRENT_ROUND} not found")
            
            # Build the cell value directly from user input
            parts = []
            if update.encontrado is not None:
                if update.encontrado:
                    parts.append("Encontrado")
                else:
                    parts.append("No encontrado")
            
            # Add selected items from que_hizo list
            if update.que_hizo:
                parts.extend(update.que_hizo)
            
            # Add free text if provided
            if update.que_hizo_texto and update.que_hizo_texto.strip():
                parts.append(update.que_hizo_texto.strip())
            
            new_value = " - ".join(parts) if parts else ""
            
            # Update round column
            safe_sheet_operation(sheet.update_cell, update.row_index, round_col_index, new_value)
            
            # Update observaciones column if exists and has content
            if observaciones_col_index and update.observaciones and update.observaciones.strip():
                safe_sheet_operation(sheet.update_cell, update.row_index, observaciones_col_index, update.observaciones.strip())
        
        await asyncio.to_thread(update_sheet)
        return {"success": True, "message": "Datos actualizados correctamente"}
    
    except Exception as e:
        logger.error(f"Error updating after visit: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/add")
async def add_person(
    location_name: str,
    person: AddPersonRequest,
    email: str = Header(None, alias="authorization")
):
    """Add a new person to the location sheet"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def add_to_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get headers to know the structure
            headers = safe_sheet_operation(sheet.row_values, 1)
            
            # Build the row data based on column structure
            # Expected: ID, '', nombre, Whatsapp, Otros, '', Direccion Primaria, Direccion Secundaria, '', Referencia, Obsevaciones, Tipo visita (Caminando)
            new_row = [
                '',  # ID (auto)
                '',  # Empty
                person.nombre,
                person.whatsapp,
                person.otros_contacto,
                '',  # Empty
                person.direccion,
                '',  # Direccion Secundaria
                person.mail,
                person.referencia,
                person.observaciones,
                person.tipo_entrega,
            ]
            
            # Append the row
            safe_sheet_operation(sheet.append_row, new_row)
        
        await asyncio.to_thread(add_to_sheet)
        return {"success": True, "message": "Persona agregada correctamente"}
    
    except Exception as e:
        logger.error(f"Error adding person: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/update-tipo")
async def update_tipo_entrega(
    location_name: str,
    update: UpdateTipoEntrega,
    email: str = Header(None, alias="authorization")
):
    """Update the delivery type (Tank/Caminando/Pendiente) for a person"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    # Validate tipo_entrega value
    valid_tipos = ['Tank', 'Caminando', 'Pendiente']
    if update.tipo_entrega not in valid_tipos:
        raise HTTPException(status_code=400, detail=f"Tipo de entrega inválido. Debe ser: {', '.join(valid_tipos)}")
    
    try:
        def update_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get headers to find tipo_entrega column
            headers = safe_sheet_operation(sheet.row_values, 1)
            tipo_col_index = None
            
            for i, header in enumerate(headers, start=1):
                header_lower = str(header).lower().strip()
                if 'tipo' in header_lower and 'visita' in header_lower:
                    tipo_col_index = i
                    break
            
            if not tipo_col_index:
                raise ValueError("Column for tipo de visita not found")
            
            # Update the cell
            safe_sheet_operation(sheet.update_cell, update.row_index, tipo_col_index, update.tipo_entrega)
        
        await asyncio.to_thread(update_sheet)
        return {"success": True, "message": f"Tipo de entrega actualizado a {update.tipo_entrega}"}
    
    except Exception as e:
        logger.error(f"Error updating tipo entrega: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/locations/{location_name}/stats")
async def get_location_stats(
    location_name: str,
    email: str = Header(None, alias="authorization")
):
    """Get statistics for a location"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        # Get all persons to calculate stats
        def get_stats():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            all_values = safe_sheet_operation(sheet.get_all_values)
            
            if len(all_values) < 2:
                return {"total": 0, "contactados": 0, "sin_contactar": 0}
            
            total = len(all_values) - 1  # Exclude header
            
            return {
                "total": total,
                "contactados": 0,  # Will be calculated from local storage on frontend
                "sin_contactar": total,
            }
        
        stats = await asyncio.to_thread(get_stats)
        return stats
    
    except Exception as e:
        logger.error(f"Error getting stats: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.get("/statistics")
async def get_statistics(email: str = Header(None, alias="authorization")):
    """Get aggregated statistics for 'Qué se hizo' items across all locations"""
    await verify_email(email)
    
    # Define the items we want to track (case-insensitive matching)
    tracked_items = ['Tefilin', 'Vela', 'Mezuza', 'Ois', 'Kit', 'Dvar Tora', 'Actividad']
    
    try:
        def calculate_stats():
            results = {
                "by_location": {},
                "by_province": {},
                "general": {item: 0 for item in tracked_items},
                "total_visits": 0,
                "total_encontrados": 0
            }
            
            for location_name, sheet_id in LOCATIONS.items():
                try:
                    sheet = gc.open_by_key(sheet_id).sheet1
                    all_values = safe_sheet_operation(sheet.get_all_values)
                    
                    if len(all_values) < 2:
                        continue
                    
                    headers = all_values[0]
                    
                    # Find the round column (5786)
                    round_col_index = None
                    direccion_col_index = None
                    for i, header in enumerate(headers):
                        if CURRENT_ROUND in str(header):
                            round_col_index = i
                        if 'direccion primaria' in str(header).lower():
                            direccion_col_index = i
                    
                    if round_col_index is None:
                        continue
                    
                    # Determine province from addresses
                    province = "Sin Provincia"
                    provinces = ['buenos aires', 'córdoba', 'santa fe', 'mendoza', 'tucumán', 
                               'entre ríos', 'salta', 'chaco', 'corrientes', 'misiones', 
                               'santiago del estero', 'san juan', 'jujuy', 'río negro', 
                               'neuquén', 'formosa', 'chubut', 'san luis', 'catamarca', 
                               'la rioja', 'la pampa', 'santa cruz', 'tierra del fuego']
                    
                    if direccion_col_index:
                        province_counts = {}
                        for row in all_values[1:]:
                            if len(row) > direccion_col_index:
                                direccion = str(row[direccion_col_index]).lower()
                                for p in provinces:
                                    if p in direccion:
                                        province_counts[p] = province_counts.get(p, 0) + 1
                        if province_counts:
                            province = max(province_counts, key=province_counts.get).title()
                    
                    # Initialize location stats
                    location_stats = {item: 0 for item in tracked_items}
                    location_visits = 0
                    location_encontrados = 0
                    
                    # Parse each row's round data
                    for row in all_values[1:]:
                        if len(row) <= round_col_index:
                            continue
                        
                        round_data = str(row[round_col_index]).lower()
                        if not round_data.strip():
                            continue
                        
                        location_visits += 1
                        results["total_visits"] += 1
                        
                        if 'encontrado' in round_data and 'no encontrado' not in round_data:
                            location_encontrados += 1
                            results["total_encontrados"] += 1
                        
                        # Count each tracked item
                        for item in tracked_items:
                            # Count occurrences of the item in the data
                            count = round_data.count(item.lower())
                            location_stats[item] += count
                            results["general"][item] += count
                    
                    # Store location results
                    results["by_location"][location_name] = {
                        **location_stats,
                        "visitas": location_visits,
                        "encontrados": location_encontrados,
                        "province": province
                    }
                    
                    # Aggregate by province
                    if province not in results["by_province"]:
                        results["by_province"][province] = {item: 0 for item in tracked_items}
                        results["by_province"][province]["visitas"] = 0
                        results["by_province"][province]["encontrados"] = 0
                    
                    for item in tracked_items:
                        results["by_province"][province][item] += location_stats[item]
                    results["by_province"][province]["visitas"] += location_visits
                    results["by_province"][province]["encontrados"] += location_encontrados
                    
                except Exception as e:
                    logger.error(f"Error processing location {location_name}: {str(e)}")
                    continue
            
            return results
        
        stats = await asyncio.to_thread(calculate_stats)
        return stats
    
    except Exception as e:
        logger.error(f"Error calculating statistics: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

# Include router
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
