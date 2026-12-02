"""Test setup: a temporary storage folder and a website password, set before the app is imported."""
import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="aivg-test-")
os.environ["STORAGE_DIR"] = _tmp
os.environ["APP_PASSWORD"] = "test-password"
os.environ["LOGIN_MAX_FAILURES"] = "3"
os.environ["MIN_FREE_DISK_MB"] = "0"
os.environ["FRONTEND_DIST"] = os.path.join(_tmp, "no-site")
# Tests never call a cloud AI, even when the developer has a key in backend/.env.
os.environ["AI_PROVIDER"] = "ollama"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import auth  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "test-password"


@pytest.fixture(autouse=True)
def _reset_login_failures():
    auth._failures.clear()
    yield
    auth._failures.clear()


@pytest.fixture
def client():
    # No `with`: the background render worker is not started, so jobs stay queued.
    return TestClient(app)


@pytest.fixture
def signed_in(client):
    assert client.get("/api/auth/check", headers={"X-App-Password": PASSWORD}).status_code == 200
    return client
