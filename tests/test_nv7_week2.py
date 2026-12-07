from datetime import timedelta
from io import BytesIO
from uuid import UUID

from docx import Document
from sqlalchemy import func, select

from backend.db.models import entities as m
from backend.services import documents, report_checks
from backend.services.theses import now
from test_core_workspace import version_headers, workspace
from test_registration import hdr, scenario

PASSAGE = "Nhóm dùng bộ lọc trung vị để loại nhiễu trước khi tách vùng tổn thương trên từng ảnh lá."


def report_bytes():
    stream = BytesIO()
    doc = Document()
    doc.add_paragraph("Khoa Công nghệ và Kỹ thuật")
    doc.add_paragraph(PASSAGE)
    doc.add_paragraph("Tài liệu tham khảo")
    doc.add_paragraph("Chuỗi tham khảo cần loại khỏi phép đối chiếu khi chỉ trùng phần danh mục này.")
    doc.save(stream)
    return stream.getvalue()


def archive_report(session, topic, student, head, advisor):
    source = m.Topic(code="NV7-KHO", department_id=topic.department_id, round_id=topic.round_id,
                     proposer_type="LECTURER", proposer_user_id=advisor.user_id,
                     current_title="Phân loại bệnh lá bằng YOLOv8", state="LOCKED")
    session.add(source)
    session.flush()
    registration = m.TopicRegistration(topic_id=source.id, round_id=source.round_id, created_by=student.id,
                                        expected_member_count=1, state="FINALIZED")
    session.add(registration)
    session.flush()
    thesis = m.Thesis(topic_id=source.id, round_id=source.round_id, department_id=source.department_id,
                      registration_id=registration.id, current_title=source.current_title, state="COMPLETED")
    session.add(thesis)
    session.flush()
    session.add(m.AdvisorAssignment(thesis_id=thesis.id, lecturer_id=advisor.id, assigned_by=head.id,
                                    effective_from=now()-timedelta(days=1)))
    file, _, _ = documents.persist_upload(session, "archive.docx", report_bytes(),
                                         "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    file.scan_state = "CLEAN"
    archive = m.ThesisArchiveVersion(thesis_id=thesis.id, file_id=file.id, version_no=1, state="ACCEPTED",
        submitted_by=student.user_id, decided_by=head.id, decided_at=now(), decision_note="Synthetic archive",
        snapshot={"topic_code": source.code, "title": source.current_title})
    session.add(archive)
    session.flush()
    return archive, thesis


def test_report_submission_and_search_use_current_authorized_archive(workspace, monkeypatch):
    client, users, students, lecturers, session, path = workspace
    thesis = session.get(m.Thesis, UUID(path.rsplit("/", 1)[-1]))
    archive, source = archive_report(session, session.get(m.Topic, thesis.topic_id), students[2], users[4], lecturers[0])
    session.commit()

    def search(as_user):
        response = client.post("/api/v1/ai/similar-topics", headers=hdr(as_user), json={"title": "YOLOv8"})
        assert response.status_code == 200, response.text
        return response.json()

    assert search(users[3])[0]["source_id"] == str(source.id)
    assert search(users[5]) == []

    def scan(file, _):
        file.scan_state = "CLEAN"
        return "CLEAN"

    monkeypatch.setattr(documents.file_scanner, "scan", scan)
    deadline = client.post(path + "/document-deadlines", headers=hdr(users[4]), json={
        "document_type": "REPORT", "due_at": (now()+timedelta(days=3)).isoformat(), "reason": "Synthetic deadline",
    })
    assert deadline.status_code == 200, deadline.text
    doc = client.post(path + "/documents", headers=hdr(users[0]), json={"document_type": "REPORT", "title": "Report"}).json()
    upload = client.post(path + f"/documents/{doc['id']}/versions", headers={
        **version_headers(users[0], doc), "X-File-Name": "report.docx", "Content-Type": "application/octet-stream",
    }, content=report_bytes())
    assert upload.status_code == 201, upload.text
    version = upload.json()["versions"][0]["id"]
    url = path + f"/documents/{doc['id']}/versions/{version}/similarity"
    assert client.get(url, headers=hdr(users[3])).json()["state"] == "PENDING"
    assert client.post(url, headers=hdr(users[0])).status_code == 202
    assert session.scalar(select(func.count()).select_from(m.ReportSimilarityJob)) == 1
    assert client.get(url, headers=hdr(users[5])).status_code == 404

    # Use the same savepoint-backed database session to exercise the worker's comparison.
    job = session.get(m.ReportSimilarityJob, UUID(version))
    job.result = report_checks.compare_archives(session, session.get(m.DocumentVersion, UUID(version)), thesis)
    job.state = "DONE"
    session.commit()
    status = client.get(url, headers=hdr(users[3])).json()
    assert status["checked_sources"] == 1
    assert len(status["matches"]) == 1 and status["matches"][0]["kind"] == "TEXT"
    assert "bộ lọc trung vị" in status["matches"][0]["left_excerpt"]
    assert status["matches"][0]["right"] == "Đoạn 2"
    assert client.get(url, headers=hdr(users[0])).json()["matches"] == []

    archive.state = "REOPENED"
    session.commit()
    assert search(users[3]) == []
    assert client.get(url, headers=hdr(users[3])).json()["matches"] == []


def test_suggestions_use_academic_interest_and_registration_rules(scenario):
    client, users, students, lecturers, topic, session = scenario
    topic.current_title, topic.description = "Phân tích ảnh lá", "Xử lý ảnh để nhận diện bệnh"
    session.add(m.TopicRequirement(topic_id=topic.id, requirement_type="TECHNOLOGY", value_text="Python"))
    off_topic = m.Topic(round_id=topic.round_id, department_id=topic.department_id,
                        proposer_user_id=users[3].id, proposer_type="LECTURER", current_title="Thư viện bằng Python",
                        code="NV7-LIB", max_students=2, state="APPROVED")
    session.add(off_topic)
    session.flush()
    session.add(m.TopicRequirement(topic_id=off_topic.id, requirement_type="TECHNOLOGY", value_text="Python"))
    session.commit()
    data = {"round_id": str(topic.round_id), "interests": "xử lý ảnh", "skills": "Python"}
    path = "/api/v1/ai/topic-recommendations"
    response = client.post(path, headers=hdr(users[0]), json=data)
    assert response.status_code == 200, response.text
    assert [row["id"] for row in response.json()] == [str(topic.id), str(off_topic.id)]
    assert any("Python" in reason for reason in response.json()[0]["reasons"])
    assert client.post(path, headers=hdr(users[3]), json=data).status_code == 403
    topic.state = "LOCKED"
    session.commit()
    assert [row["id"] for row in client.post(path, headers=hdr(users[0]), json=data).json()] == [str(off_topic.id)]
    created = client.post("/api/v1/topic-registrations", headers=hdr(users[0]),
                          json={"topic_id": str(off_topic.id), "confirm_creator": True})
    assert created.status_code == 201, created.text
    assert client.post(path, headers=hdr(users[0]), json=data).json() == []


def test_passage_extraction_keeps_locations_and_excludes_references():
    body, partial = report_checks.passages([
        ("Đoạn 1", "Khoa Công nghệ và Kỹ thuật", "TEXT"),
        ("Đoạn 2", PASSAGE, "TEXT"),
        ("Đoạn 3", "Tài liệu tham khảo", "TEXT"),
        ("Đoạn 4", PASSAGE, "TEXT"),
    ])
    assert not partial and len(body) == 1
    assert report_checks.passage_matches(body, body)[0]["left"] == "Đoạn 2"
