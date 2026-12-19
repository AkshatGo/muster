from fastapi.testclient import TestClient

from muster.api.app import create_app
from muster.config import Settings


def test_bare_address_leads_to_the_console() -> None:
    app = create_app(settings=Settings(database_url="sqlite+aiosqlite:///:memory:"))
    with TestClient(app) as client:
        response = client.get("/", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"] == "/console"


def test_bare_address_without_console_names_the_service() -> None:
    settings = Settings(database_url="sqlite+aiosqlite:///:memory:", console_enabled=False)
    with TestClient(create_app(settings=settings)) as client:
        response = client.get("/")
    assert response.status_code == 200
    assert response.json()["service"] == "muster"
