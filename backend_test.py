#!/usr/bin/env python3
"""
Backend API Testing for Mitzva Tank Delivery Management App
Tests all backend endpoints with real Google Sheets integration
"""

import requests
import json
import sys
from typing import Dict, Any, List

# Backend URL from environment
BACKEND_URL = "https://delivery-tracker-427.preview.emergentagent.com/api"

# Test credentials
AUTHORIZED_EMAIL = "lior.duek15@gmail.com"
UNAUTHORIZED_EMAIL = "test@example.com"
TEST_LOCATION = "Zarate"

# Colors for output
GREEN = '\033[92m'
RED = '\033[91m'
YELLOW = '\033[93m'
BLUE = '\033[94m'
RESET = '\033[0m'

class TestResults:
    def __init__(self):
        self.passed = []
        self.failed = []
        self.warnings = []
    
    def add_pass(self, test_name: str, details: str = ""):
        self.passed.append((test_name, details))
        print(f"{GREEN}✓ PASS{RESET}: {test_name}")
        if details:
            print(f"  {details}")
    
    def add_fail(self, test_name: str, details: str):
        self.failed.append((test_name, details))
        print(f"{RED}✗ FAIL{RESET}: {test_name}")
        print(f"  {RED}{details}{RESET}")
    
    def add_warning(self, test_name: str, details: str):
        self.warnings.append((test_name, details))
        print(f"{YELLOW}⚠ WARNING{RESET}: {test_name}")
        print(f"  {YELLOW}{details}{RESET}")
    
    def summary(self):
        print("\n" + "="*80)
        print(f"{BLUE}TEST SUMMARY{RESET}")
        print("="*80)
        print(f"{GREEN}Passed: {len(self.passed)}{RESET}")
        print(f"{RED}Failed: {len(self.failed)}{RESET}")
        print(f"{YELLOW}Warnings: {len(self.warnings)}{RESET}")
        
        if self.failed:
            print(f"\n{RED}FAILED TESTS:{RESET}")
            for test_name, details in self.failed:
                print(f"  • {test_name}")
                print(f"    {details}")
        
        if self.warnings:
            print(f"\n{YELLOW}WARNINGS:{RESET}")
            for test_name, details in self.warnings:
                print(f"  • {test_name}")
                print(f"    {details}")
        
        return len(self.failed) == 0

results = TestResults()

def test_auth_authorized():
    """Test authentication with authorized email"""
    print(f"\n{BLUE}Testing: POST /api/auth/login (authorized){RESET}")
    
    try:
        response = requests.post(
            f"{BACKEND_URL}/auth/login",
            json={"email": AUTHORIZED_EMAIL},
            timeout=10
        )
        
        if response.status_code != 200:
            results.add_fail(
                "Auth - Authorized Email",
                f"Expected status 200, got {response.status_code}. Response: {response.text}"
            )
            return None
        
        data = response.json()
        
        if not data.get("success"):
            results.add_fail(
                "Auth - Authorized Email",
                f"Expected success=true, got {data}"
            )
            return None
        
        if data.get("email") != AUTHORIZED_EMAIL:
            results.add_fail(
                "Auth - Authorized Email",
                f"Expected email={AUTHORIZED_EMAIL}, got {data.get('email')}"
            )
            return None
        
        results.add_pass(
            "Auth - Authorized Email",
            f"Successfully authenticated {AUTHORIZED_EMAIL}"
        )
        return AUTHORIZED_EMAIL
    
    except Exception as e:
        results.add_fail("Auth - Authorized Email", f"Exception: {str(e)}")
        return None

def test_auth_unauthorized():
    """Test authentication with unauthorized email"""
    print(f"\n{BLUE}Testing: POST /api/auth/login (unauthorized){RESET}")
    
    try:
        response = requests.post(
            f"{BACKEND_URL}/auth/login",
            json={"email": UNAUTHORIZED_EMAIL},
            timeout=10
        )
        
        if response.status_code != 200:
            results.add_fail(
                "Auth - Unauthorized Email",
                f"Expected status 200, got {response.status_code}. Response: {response.text}"
            )
            return
        
        data = response.json()
        
        if data.get("success") != False:
            results.add_fail(
                "Auth - Unauthorized Email",
                f"Expected success=false, got {data}"
            )
            return
        
        results.add_pass(
            "Auth - Unauthorized Email",
            f"Correctly rejected {UNAUTHORIZED_EMAIL}"
        )
    
    except Exception as e:
        results.add_fail("Auth - Unauthorized Email", f"Exception: {str(e)}")

def test_get_locations(email: str):
    """Test getting locations list"""
    print(f"\n{BLUE}Testing: GET /api/locations{RESET}")
    
    try:
        response = requests.get(
            f"{BACKEND_URL}/locations",
            headers={"authorization": email},
            timeout=10
        )
        
        if response.status_code != 200:
            results.add_fail(
                "Get Locations",
                f"Expected status 200, got {response.status_code}. Response: {response.text}"
            )
            return None
        
        data = response.json()
        
        if not isinstance(data, list):
            results.add_fail(
                "Get Locations",
                f"Expected list response, got {type(data)}"
            )
            return None
        
        if len(data) == 0:
            results.add_fail(
                "Get Locations",
                "Expected at least one location, got empty list"
            )
            return None
        
        # Check if Zarate is in the list
        zarate_found = False
        for location in data:
            if location.get("name") == TEST_LOCATION:
                zarate_found = True
                if not location.get("sheet_id"):
                    results.add_fail(
                        "Get Locations",
                        f"Location {TEST_LOCATION} missing sheet_id"
                    )
                    return None
        
        if not zarate_found:
            results.add_fail(
                "Get Locations",
                f"Location {TEST_LOCATION} not found in response"
            )
            return None
        
        results.add_pass(
            "Get Locations",
            f"Found {len(data)} location(s): {[loc['name'] for loc in data]}"
        )
        return data
    
    except Exception as e:
        results.add_fail("Get Locations", f"Exception: {str(e)}")
        return None

def test_get_locations_no_auth():
    """Test getting locations without authorization"""
    print(f"\n{BLUE}Testing: GET /api/locations (no auth){RESET}")
    
    try:
        response = requests.get(
            f"{BACKEND_URL}/locations",
            timeout=10
        )
        
        if response.status_code == 200:
            results.add_fail(
                "Get Locations - No Auth",
                "Expected 401/403, but got 200. Endpoint should require authentication!"
            )
            return
        
        if response.status_code not in [401, 403]:
            results.add_warning(
                "Get Locations - No Auth",
                f"Expected 401/403, got {response.status_code}"
            )
            return
        
        results.add_pass(
            "Get Locations - No Auth",
            f"Correctly rejected request without auth (status {response.status_code})"
        )
    
    except Exception as e:
        results.add_fail("Get Locations - No Auth", f"Exception: {str(e)}")

def test_get_persons(email: str):
    """Test getting persons from a location"""
    print(f"\n{BLUE}Testing: GET /api/persons/{TEST_LOCATION}{RESET}")
    
    try:
        response = requests.get(
            f"{BACKEND_URL}/persons/{TEST_LOCATION}",
            headers={"authorization": email},
            timeout=30  # Longer timeout for Google Sheets API
        )
        
        if response.status_code != 200:
            results.add_fail(
                "Get Persons",
                f"Expected status 200, got {response.status_code}. Response: {response.text}"
            )
            return None
        
        data = response.json()
        
        if not isinstance(data, list):
            results.add_fail(
                "Get Persons",
                f"Expected list response, got {type(data)}"
            )
            return None
        
        if len(data) == 0:
            results.add_warning(
                "Get Persons",
                "Got empty list - sheet might be empty or round column not found"
            )
            return None
        
        # Validate first person structure
        person = data[0]
        required_fields = [
            "row_index", "nombre", "whatsapp", "otros_contacto",
            "direccion", "mail", "referencia", "observaciones", "tipo_entrega"
        ]
        
        missing_fields = [field for field in required_fields if field not in person]
        if missing_fields:
            results.add_fail(
                "Get Persons",
                f"Missing required fields: {missing_fields}"
            )
            return None
        
        # Check for round data fields
        round_fields = [
            "antes_contacto", "antes_notas",
            "despues_encontrado", "despues_entregado", "despues_que_hizo"
        ]
        
        has_round_data = any(person.get(field) is not None for field in round_fields)
        
        results.add_pass(
            "Get Persons",
            f"Retrieved {len(data)} person(s). Round data present: {has_round_data}"
        )
        
        # Print sample person for debugging
        print(f"  Sample person: {person.get('nombre')} (row {person.get('row_index')})")
        
        return data
    
    except Exception as e:
        results.add_fail("Get Persons", f"Exception: {str(e)}")
        return None

def test_update_before_visit(email: str, persons: List[Dict]):
    """Test updating before-visit data"""
    print(f"\n{BLUE}Testing: POST /api/persons/{TEST_LOCATION}/before-visit{RESET}")
    
    if not persons or len(persons) == 0:
        results.add_warning(
            "Update Before Visit",
            "Skipped - no persons available for testing"
        )
        return None
    
    # Use the first person for testing
    test_person = persons[0]
    row_index = test_person["row_index"]
    
    try:
        # Update before-visit data
        update_data = {
            "row_index": row_index,
            "contacto": True,
            "notas": "Test notes from automated testing"
        }
        
        response = requests.post(
            f"{BACKEND_URL}/persons/{TEST_LOCATION}/before-visit",
            headers={"authorization": email},
            json=update_data,
            timeout=30
        )
        
        if response.status_code != 200:
            results.add_fail(
                "Update Before Visit",
                f"Expected status 200, got {response.status_code}. Response: {response.text}"
            )
            return None
        
        data = response.json()
        
        if not data.get("success"):
            results.add_fail(
                "Update Before Visit",
                f"Expected success=true, got {data}"
            )
            return None
        
        # Verify the update by reading back
        print(f"  Verifying update by reading back data...")
        verify_response = requests.get(
            f"{BACKEND_URL}/persons/{TEST_LOCATION}",
            headers={"authorization": email},
            timeout=30
        )
        
        if verify_response.status_code == 200:
            verify_data = verify_response.json()
            updated_person = next((p for p in verify_data if p["row_index"] == row_index), None)
            
            if updated_person:
                if updated_person.get("antes_contacto") == True and updated_person.get("antes_notas") == update_data["notas"]:
                    results.add_pass(
                        "Update Before Visit",
                        f"Successfully updated and verified row {row_index}"
                    )
                    return updated_person
                else:
                    results.add_fail(
                        "Update Before Visit",
                        f"Update succeeded but verification failed. Expected contacto=True and notas='{update_data['notas']}', got contacto={updated_person.get('antes_contacto')}, notas={updated_person.get('antes_notas')}"
                    )
                    return None
            else:
                results.add_warning(
                    "Update Before Visit",
                    f"Update succeeded but couldn't find row {row_index} in verification"
                )
                return None
        else:
            results.add_warning(
                "Update Before Visit",
                f"Update succeeded but verification failed with status {verify_response.status_code}"
            )
            return None
    
    except Exception as e:
        results.add_fail("Update Before Visit", f"Exception: {str(e)}")
        return None

def test_update_after_visit(email: str, persons: List[Dict]):
    """Test updating after-visit data"""
    print(f"\n{BLUE}Testing: POST /api/persons/{TEST_LOCATION}/after-visit{RESET}")
    
    if not persons or len(persons) == 0:
        results.add_warning(
            "Update After Visit",
            "Skipped - no persons available for testing"
        )
        return None
    
    # Use the first person for testing
    test_person = persons[0]
    row_index = test_person["row_index"]
    
    try:
        # Update after-visit data
        update_data = {
            "row_index": row_index,
            "encontrado": True,
            "entregado": True,
            "que_hizo": "Test delivery from automated testing"
        }
        
        response = requests.post(
            f"{BACKEND_URL}/persons/{TEST_LOCATION}/after-visit",
            headers={"authorization": email},
            json=update_data,
            timeout=30
        )
        
        if response.status_code != 200:
            results.add_fail(
                "Update After Visit",
                f"Expected status 200, got {response.status_code}. Response: {response.text}"
            )
            return None
        
        data = response.json()
        
        if not data.get("success"):
            results.add_fail(
                "Update After Visit",
                f"Expected success=true, got {data}"
            )
            return None
        
        # Verify the update by reading back
        print(f"  Verifying update by reading back data...")
        verify_response = requests.get(
            f"{BACKEND_URL}/persons/{TEST_LOCATION}",
            headers={"authorization": email},
            timeout=30
        )
        
        if verify_response.status_code == 200:
            verify_data = verify_response.json()
            updated_person = next((p for p in verify_data if p["row_index"] == row_index), None)
            
            if updated_person:
                # Check if after-visit data is present
                if (updated_person.get("despues_encontrado") == True and 
                    updated_person.get("despues_entregado") == True and 
                    updated_person.get("despues_que_hizo") == update_data["que_hizo"]):
                    
                    # Also verify that before-visit data is preserved
                    before_data_preserved = (
                        updated_person.get("antes_contacto") is not None or
                        updated_person.get("antes_notas") is not None
                    )
                    
                    if before_data_preserved:
                        results.add_pass(
                            "Update After Visit",
                            f"Successfully updated row {row_index} and preserved before-visit data"
                        )
                    else:
                        results.add_pass(
                            "Update After Visit",
                            f"Successfully updated row {row_index} (no before-visit data to preserve)"
                        )
                    return updated_person
                else:
                    results.add_fail(
                        "Update After Visit",
                        f"Update succeeded but verification failed. Expected encontrado=True, entregado=True, que_hizo='{update_data['que_hizo']}', got encontrado={updated_person.get('despues_encontrado')}, entregado={updated_person.get('despues_entregado')}, que_hizo={updated_person.get('despues_que_hizo')}"
                    )
                    return None
            else:
                results.add_warning(
                    "Update After Visit",
                    f"Update succeeded but couldn't find row {row_index} in verification"
                )
                return None
        else:
            results.add_warning(
                "Update After Visit",
                f"Update succeeded but verification failed with status {verify_response.status_code}"
            )
            return None
    
    except Exception as e:
        results.add_fail("Update After Visit", f"Exception: {str(e)}")
        return None

def main():
    print(f"{BLUE}{'='*80}{RESET}")
    print(f"{BLUE}Mitzva Tank Backend API Testing{RESET}")
    print(f"{BLUE}{'='*80}{RESET}")
    print(f"Backend URL: {BACKEND_URL}")
    print(f"Test Location: {TEST_LOCATION}")
    print(f"Authorized Email: {AUTHORIZED_EMAIL}")
    
    # Test 1: Authentication with authorized email
    email = test_auth_authorized()
    if not email:
        print(f"\n{RED}Cannot proceed without valid authentication{RESET}")
        results.summary()
        sys.exit(1)
    
    # Test 2: Authentication with unauthorized email
    test_auth_unauthorized()
    
    # Test 3: Get locations without auth
    test_get_locations_no_auth()
    
    # Test 4: Get locations with auth
    locations = test_get_locations(email)
    
    # Test 5: Get persons
    persons = test_get_persons(email)
    
    # Test 6: Update before visit
    if persons:
        test_update_before_visit(email, persons)
    
    # Test 7: Update after visit
    if persons:
        test_update_after_visit(email, persons)
    
    # Print summary
    success = results.summary()
    
    sys.exit(0 if success else 1)

if __name__ == "__main__":
    main()
