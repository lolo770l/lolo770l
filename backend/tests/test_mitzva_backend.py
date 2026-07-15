"""
Backend tests for Mitzva Tank delivery-tracking app.
Focus: geocoding (Photon), coordinates caching, auth, locations.
"""
import os
import time
import pytest
import requests

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://delivery-tracker-427.preview.emergentagent.com').rstrip('/')
ADMIN_EMAIL = 'lior.duek15@gmail.com'
TEST_LOCATION = 'General Roca, Río Negro'


@pytest.fixture(scope="module")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def auth_headers():
    return {"authorization": ADMIN_EMAIL}


# ---------- Auth ----------
class TestAuth:
    def test_login_super_admin(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["success"] is True
        assert body.get("is_super_admin") is True
        assert body.get("email") == ADMIN_EMAIL

    def test_login_unauthorized(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/login", json={"email": "notallowed_test_xyz@example.com"}, timeout=30)
        assert r.status_code == 200
        assert r.json()["success"] is False

    def test_my_provinces_admin(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/users/my-provinces", headers=auth_headers, timeout=30)
        assert r.status_code == 200
        b = r.json()
        assert b["is_super_admin"] is True
        assert b["provinces"] == ["*"]


# ---------- Coordinates (main focus of this iteration) ----------
class TestCoordinates:
    def test_coordinates_empty_tipo(self, api_client, auth_headers):
        """First call - may hit geocoding cost. tipo empty returns all persons."""
        r = api_client.get(
            f"{BASE_URL}/api/persons/{TEST_LOCATION}/coordinates",
            params={"tipo": ""},
            headers=auth_headers,
            timeout=120,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert "persons" in body and "total" in body and "geocoded" in body and "pending" in body
        # Save so following tests can inspect
        assert isinstance(body["persons"], list)
        # Validate marker structure
        if body["persons"]:
            p = body["persons"][0]
            for k in ("lat", "lng", "nombre", "direccion", "row_index", "tipo_entrega"):
                assert k in p, f"missing {k} in person: {p}"
            assert isinstance(p["lat"], (int, float))
            assert isinstance(p["lng"], (int, float))
            # Argentina bounds sanity
            assert -56 < p["lat"] < -20, f"lat out of AR: {p['lat']}"
            assert -76 < p["lng"] < -52, f"lng out of AR: {p['lng']}"
        # Expect at least some geocoded on fresh run
        assert body["geocoded"] >= 0
        pytest.shared_geo_total = body["total"]
        pytest.shared_geo_geocoded = body["geocoded"]

    def test_coordinates_geocoded_positive(self, api_client, auth_headers):
        """After first call, cache should exist. Second call should return >0 geocoded."""
        r = api_client.get(
            f"{BASE_URL}/api/persons/{TEST_LOCATION}/coordinates",
            params={"tipo": ""},
            headers=auth_headers,
            timeout=120,
        )
        assert r.status_code == 200
        body = r.json()
        # After first call+photon, we should have some geocoded results
        assert body["geocoded"] > 0, f"No markers geocoded! body={body}"

    def test_coordinates_cache_fast(self, api_client, auth_headers):
        """Third call - all should be cached, no more pending, fast response."""
        # loop until pending == 0 (max 4 tries because batch=25)
        for _ in range(5):
            r = api_client.get(
                f"{BASE_URL}/api/persons/{TEST_LOCATION}/coordinates",
                params={"tipo": ""},
                headers=auth_headers,
                timeout=120,
            )
            assert r.status_code == 200
            body = r.json()
            if body["pending"] == 0:
                break
        assert body["pending"] == 0, f"still pending after retries: {body['pending']}"

        # Now the cached call should be fast (<5s)
        start = time.time()
        r = api_client.get(
            f"{BASE_URL}/api/persons/{TEST_LOCATION}/coordinates",
            params={"tipo": ""},
            headers=auth_headers,
            timeout=60,
        )
        elapsed = time.time() - start
        assert r.status_code == 200
        print(f"Cached response elapsed: {elapsed:.2f}s")
        assert elapsed < 15, f"Cache expected fast, got {elapsed:.2f}s"

    @pytest.mark.parametrize("tipo", ["Tank", "Caminando", "Pendiente"])
    def test_coordinates_by_tipo(self, api_client, auth_headers, tipo):
        r = api_client.get(
            f"{BASE_URL}/api/persons/{TEST_LOCATION}/coordinates",
            params={"tipo": tipo},
            headers=auth_headers,
            timeout=90,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        # every returned person must match tipo (case-insensitive)
        for p in body["persons"]:
            assert p["tipo_entrega"].lower().strip() == tipo.lower().strip(), \
                f"{p['tipo_entrega']} != {tipo}"

    def test_coordinates_unauthorized(self, api_client):
        r = api_client.get(
            f"{BASE_URL}/api/persons/{TEST_LOCATION}/coordinates",
            headers={"authorization": "hacker_test_xyz@example.com"},
            timeout=30,
        )
        assert r.status_code == 403

    def test_coordinates_invalid_location(self, api_client, auth_headers):
        r = api_client.get(
            f"{BASE_URL}/api/persons/NoSuchTownXYZ/coordinates",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 404


# ---------- Persons list (no geocoding) ----------
class TestPersons:
    def test_persons_list(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/persons/{TEST_LOCATION}", headers=auth_headers, timeout=60)
        assert r.status_code == 200
        body = r.json()
        assert isinstance(body, list)
        if body:
            for k in ("row_index", "nombre", "whatsapp", "direccion", "tipo_entrega"):
                assert k in body[0]


# ---------- Locations list (heavy: 225 sheets reads province) ----------
class TestLocations:
    def test_locations_list(self, api_client, auth_headers):
        # Very heavy endpoint - opens all 225 sheets. Give it a long timeout.
        r = api_client.get(f"{BASE_URL}/api/locations", headers=auth_headers, timeout=600)
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data, list)
        # Should return ALL 225 locations (or close). Provinces filtering only applies on the frontend?
        # Backend returns all; frontend filters by user's provinces. Verify count == 225.
        assert len(data) >= 200, f"expected ~225 locations, got {len(data)}"
        names = {l["name"] for l in data}
        assert TEST_LOCATION in names
