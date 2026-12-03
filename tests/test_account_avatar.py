from io import BytesIO
from uuid import uuid4

from PIL import Image

from backend.db.models import entities as m
from test_registration import hdr, scenario


def test_avatar_is_private_persists_and_does_not_invalidate_credentials(scenario, monkeypatch, tmp_path):
    client, users, _, lecturers, _, session = scenario
    monkeypatch.setenv("KLTN_DOCUMENT_DIR", str(tmp_path))

    def clean(stored, path):
        stored.scan_state = "CLEAN"
        return stored.scan_state

    monkeypatch.setattr("backend.services.file_scanner.scan", clean)
    admin = m.UserAccount(id=uuid4(), external_subject=uuid4().hex, base_role="ADMIN", status="ACTIVE")
    session.add(admin)
    session.commit()
    route = "/api/v1/account/avatar"
    output = BytesIO()
    Image.new("RGB", (64, 40), "green").save(output, format="PNG")
    photo = output.getvalue()

    assert client.get(route).status_code == 401
    for user in (users[0], users[3], admin):
        before = user.row_version
        assert client.post(route, headers=hdr(user), content=photo).status_code == 204
        result = client.get("/api/v1/me/context", headers=hdr(user)).json()
        assert result["avatar_url"].startswith(route + "?v=")
        response = client.get(result["avatar_url"], headers=hdr(user))
        assert response.status_code == 200 and response.headers["cache-control"] == "private, no-store"
        with Image.open(BytesIO(response.content)) as image:
            assert image.size == (512, 512)
        assert client.get(result["avatar_url"], headers=hdr(users[1])).status_code == 404
        session.refresh(user)
        assert user.row_version == before
        audit = client.get("/api/v1/activity", params={"resource_id": str(user.id)}, headers=hdr(user)).json()
        item = next(item for item in audit["items"] if item["action"] == "ACCOUNT_AVATAR_UPDATED")
        found = client.get("/api/v1/activity", params={"search": item["id"]}, headers=hdr(user)).json()
        assert [row["id"] for row in found["items"]] == [item["id"]]
        assert client.get("/api/v1/activity", params={"search": item["id"]}, headers=hdr(users[1])).json()["total"] == 0
        assert client.post(route, headers=hdr(user), content=b"not an image").status_code == 422
        assert client.get(route, headers=hdr(user)).status_code == 200
        assert client.delete(route, headers=hdr(user)).status_code == 204
        assert client.get(route, headers=hdr(user)).status_code == 404
    session.refresh(lecturers[0])
    assert lecturers[0].avatar_file_id is None


def test_avatar_keeps_previous_image_if_scanner_is_unavailable(scenario, monkeypatch, tmp_path):
    client, users, _, _, _, _ = scenario
    monkeypatch.setenv("KLTN_DOCUMENT_DIR", str(tmp_path))
    output = BytesIO()
    Image.new("RGB", (64, 40), "green").save(output, format="PNG")
    route = "/api/v1/account/avatar"
    def clean(stored, path):
        stored.scan_state = "CLEAN"
        return stored.scan_state

    monkeypatch.setattr("backend.services.file_scanner.scan", clean)
    assert client.post(route, headers=hdr(users[0]), content=output.getvalue()).status_code == 204
    previous = client.get(route, headers=hdr(users[0])).content
    files = list(tmp_path.iterdir())
    monkeypatch.setattr("backend.services.file_scanner.scan", lambda *_: "FAILED")
    assert client.post(route, headers=hdr(users[0]), content=output.getvalue()).status_code == 503
    assert client.get(route, headers=hdr(users[0])).content == previous
    assert list(tmp_path.iterdir()) == files
