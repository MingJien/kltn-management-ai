"""Seed synthetic approved archives and a report awaiting the actual worker."""
from datetime import timedelta
from io import BytesIO
from uuid import uuid4

from docx import Document

from backend.db.models import entities as m
from backend.services import documents, report_checks
from tools.seed_demo import uid


def seed(session, instant):
    advisor = session.get(m.LecturerProfile, uid("lecturer-1"))
    head = session.get(m.LecturerProfile, uid("lecturer-2"))
    advisor.profile_verified_at = instant
    advisor.profile_data = {"specializations": ["Thị giác máy tính"], "research_interests": []}
    paragraph = "Nhóm dùng bộ lọc trung vị để loại nhiễu trước khi tách vùng tổn thương trên từng ảnh lá."
    word = Document()
    word.add_paragraph(paragraph)
    stream = BytesIO()
    word.save(stream)
    data = stream.getvalue()

    def thesis_for(number, code, title, state):
        student = session.get(m.StudentProfile, uid(f"student-{number}"))
        topic = m.Topic(code=code, current_title=title, proposer_type="LECTURER", proposer_user_id=advisor.user_id,
                        receiving_lecturer_id=advisor.id, round_id=uid("round"), department_id=student.department_id,
                        state="LOCKED", max_students=1)
        session.add(topic)
        session.flush()
        group = m.TopicRegistration(topic_id=topic.id, round_id=topic.round_id, created_by=student.id,
                                    expected_member_count=1, state="FINALIZED")
        session.add(group)
        session.flush()
        thesis = m.Thesis(topic_id=topic.id, round_id=topic.round_id, registration_id=group.id,
                          department_id=topic.department_id, current_title=title, state=state)
        session.add(thesis)
        session.flush()
        session.add_all([
            m.ThesisMember(thesis_id=thesis.id, student_id=student.id, joined_at=instant, is_coordinator=True),
            m.AdvisorAssignment(thesis_id=thesis.id, lecturer_id=advisor.id, assigned_by=head.user_id,
                                effective_from=instant-timedelta(days=1)),
        ])
        file, digest, path = documents.persist_upload(session, f"{code}.docx", data,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        documents.file_scanner.scan(file, path)
        documents.require_clean(file, "chuẩn bị dữ liệu NV7")
        return thesis, student, file, digest

    source, author, file, _ = thesis_for(2, "E2E-NV7-KHO", "Phân loại ảnh lá bằng YOLOv8", "COMPLETED")
    archive_id = uuid4()
    session.add(m.ThesisArchiveVersion(id=archive_id, thesis_id=source.id, file_id=file.id, submitted_by=author.user_id,
        version_no=1, state="ACCEPTED", snapshot={"title": source.current_title, "topic_code": "E2E-NV7-KHO"},
        decided_by=head.user_id, decided_at=instant, decision_note="Synthetic NV7 acceptance"))
    target, student, file, digest = thesis_for(1, "E2E-NV7-BC", "Thử đối chiếu ảnh lá", "IN_PROGRESS")
    doc = m.Document(thesis_id=target.id, document_type="REPORT", state="ACTIVE",
                     visibility="ASSIGNED", title="Cuốn báo cáo thử NV7")
    session.add(doc)
    session.flush()
    version = m.DocumentVersion(document_id=doc.id, version_no=1, stored_file_id=file.id, submitted_by=student.id,
                                submitted_at=instant, content_sha256=digest, state="SUBMITTED")
    session.add(version)
    session.flush()
    report_checks.enqueue(session, version.id)
    current_round = session.get(m.ThesisRound, target.round_id)
    round_ = m.ThesisRound(academic_year_id=current_round.academic_year_id, code="E2E-NV7-MO", round_type="MAIN",
                          opens_at=instant-timedelta(days=1), closes_at=instant+timedelta(days=1), state="OPEN")
    session.add(round_)
    session.flush()
    session.add(m.EligibilitySnapshot(student_id=author.id, round_id=round_.id, version=1, state="CONFIRMED",
                                     evidence_ref="SYNTHETIC", captured_at=instant, confirmed_at=instant,
                                     confirmed_by=head.user_id))
    topic = m.Topic(code="E2E-NV7-MO", current_title="Xử lý ảnh nhận diện bệnh cây", proposer_type="LECTURER",
                    proposer_user_id=advisor.user_id, receiving_lecturer_id=advisor.id, round_id=round_.id,
                    department_id=target.department_id, max_students=1, state="APPROVED")
    session.add(topic)
    session.flush()
    session.add(m.TopicRequirement(topic_id=topic.id, requirement_type="TECHNOLOGY", value_text="Python"))
    return target.id, source.id, topic.round_id
