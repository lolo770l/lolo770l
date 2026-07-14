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

class UserListResponse(BaseModel):
    email: str
    added_by: Optional[str] = None
    created_at: Optional[str] = None

class LocationInfo(BaseModel):
    name: str
    sheet_id: str

class PersonData(BaseModel):
    row_index: int
    nombre: str
    whatsapp: str
    otros_contacto: str
    direccion: str
    mail: str
    referencia: str
    observaciones: str
    tipo_entrega: str
    antes_contacto: Optional[bool] = None
    antes_notas: Optional[str] = None
    despues_encontrado: Optional[bool] = None
    despues_entregado: Optional[bool] = None
    despues_que_hizo: Optional[str] = None

class UpdateBeforeVisit(BaseModel):
    row_index: int
    contacto: bool
    notas: str

class UpdateAfterVisit(BaseModel):
    row_index: int
    encontrado: bool
    entregado: bool
    que_hizo: str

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
    """Get list of available locations"""
    await verify_email(email)
    return [LocationInfo(name=name, sheet_id=sheet_id) for name, sheet_id in LOCATIONS.items()]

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
            created_at=user.get("created_at", "Unknown")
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
    
    # Add to database
    await db.authorized_users.insert_one({
        "email": new_email,
        "added_by": email,
        "created_at": datetime.utcnow().isoformat()
    })
    
    return {"success": True, "message": f"Usuario {new_email} agregado correctamente"}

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
            if 'nombre' in header_lower:
                base_cols['nombre'] = i
            elif 'whatsapp' in header_lower or 'celular' in header_lower:
                base_cols['whatsapp'] = i
            elif 'otros' in header_lower or 'contacto' in header_lower:
                if 'otros' not in base_cols:  # Take first match
                    base_cols['otros'] = i
            elif 'direccion' in header_lower or 'dirección' in header_lower:
                base_cols['direccion'] = i
            elif 'mail' in header_lower or 'email' in header_lower or 'e-mail' in header_lower:
                base_cols['mail'] = i
            elif 'referencia' in header_lower:
                base_cols['referencia'] = i
            elif 'observacion' in header_lower:
                base_cols['observaciones'] = i
            elif 'tipo' in header_lower and 'entrega' in header_lower:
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
            
            # Get current round data (format: "contacto:true|notas:...|encontrado:true|entregado:true|que_hizo:...")
            round_data = row[round_col_index] if round_col_index and len(row) > round_col_index else ''
            
            # Parse round data
            antes_contacto = None
            antes_notas = None
            despues_encontrado = None
            despues_entregado = None
            despues_que_hizo = None
            
            if round_data:
                parts = round_data.split('|')
                for part in parts:
                    if ':' in part:
                        key, value = part.split(':', 1)
                        if key == 'contacto':
                            antes_contacto = value.lower() == 'true'
                        elif key == 'notas':
                            antes_notas = value
                        elif key == 'encontrado':
                            despues_encontrado = value.lower() == 'true'
                        elif key == 'entregado':
                            despues_entregado = value.lower() == 'true'
                        elif key == 'que_hizo':
                            despues_que_hizo = value
            
            person = PersonData(
                row_index=idx,
                nombre=row[base_cols['nombre']],
                whatsapp=row[base_cols['whatsapp']],
                otros_contacto=row[base_cols['otros']],
                direccion=row[base_cols['direccion']],
                mail=row[base_cols['mail']],
                referencia=row[base_cols['referencia']],
                observaciones=row[base_cols['observaciones']],
                tipo_entrega=row[base_cols['tipo_entrega']],
                antes_contacto=antes_contacto,
                antes_notas=antes_notas,
                despues_encontrado=despues_encontrado,
                despues_entregado=despues_entregado,
                despues_que_hizo=despues_que_hizo
            )
            persons.append(person)
        
        return persons
    
    except Exception as e:
        logger.error(f"Error fetching persons: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/before-visit")
async def update_before_visit(
    location_name: str,
    update: UpdateBeforeVisit,
    email: str = Header(None, alias="authorization")
):
    """Update 'before visit' data for a person"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def update_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get current data
            headers = safe_sheet_operation(sheet.row_values, 1)
            round_col_index = None
            for i, header in enumerate(headers, start=1):
                if CURRENT_ROUND in str(header):
                    round_col_index = i
                    break
            
            if not round_col_index:
                raise ValueError(f"Column for round {CURRENT_ROUND} not found")
            
            # Get existing round data
            cell_value = safe_sheet_operation(sheet.cell, update.row_index, round_col_index).value or ''
            
            # Parse existing data
            data_dict = {}
            if cell_value:
                for part in cell_value.split('|'):
                    if ':' in part:
                        key, value = part.split(':', 1)
                        data_dict[key] = value
            
            # Update before-visit data
            data_dict['contacto'] = str(update.contacto).lower()
            data_dict['notas'] = update.notas
            
            # Reconstruct the cell value
            new_value = '|'.join([f"{k}:{v}" for k, v in data_dict.items()])
            
            # Update cell
            safe_sheet_operation(sheet.update_cell, update.row_index, round_col_index, new_value)
        
        await asyncio.to_thread(update_sheet)
        return {"success": True, "message": "Datos actualizados correctamente"}
    
    except Exception as e:
        logger.error(f"Error updating before visit: {str(e)}")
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
            for i, header in enumerate(headers, start=1):
                if CURRENT_ROUND in str(header):
                    round_col_index = i
                    break
            
            if not round_col_index:
                raise ValueError(f"Column for round {CURRENT_ROUND} not found")
            
            # Get existing round data
            cell_value = safe_sheet_operation(sheet.cell, update.row_index, round_col_index).value or ''
            
            # Parse existing data
            data_dict = {}
            if cell_value:
                for part in cell_value.split('|'):
                    if ':' in part:
                        key, value = part.split(':', 1)
                        data_dict[key] = value
            
            # Update after-visit data
            data_dict['encontrado'] = str(update.encontrado).lower()
            data_dict['entregado'] = str(update.entregado).lower()
            data_dict['que_hizo'] = update.que_hizo
            
            # Reconstruct the cell value
            new_value = '|'.join([f"{k}:{v}" for k, v in data_dict.items()])
            
            # Update cell
            safe_sheet_operation(sheet.update_cell, update.row_index, round_col_index, new_value)
        
        await asyncio.to_thread(update_sheet)
        return {"success": True, "message": "Datos actualizados correctamente"}
    
    except Exception as e:
        logger.error(f"Error updating after visit: {str(e)}")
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
