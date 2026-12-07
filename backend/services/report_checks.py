"""Post-submission comparison against approved archives in the same department."""
from contextlib import contextmanager
from datetime import timedelta
from difflib import SequenceMatcher
from pathlib import Path
from time import monotonic
from types import SimpleNamespace
from uuid import UUID
import logging
import re
import unicodedata

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from backend.ai.ranking import lexical, nearest_passages, terms
from backend.api.dependencies import get_session
from backend.db.models import entities as m
from backend.services import archive_search, documents, report_similarity, thesis_archive
from backend.services.theses import now, thesis_access

log = logging.getLogger(__name__)
worker_session = contextmanager(get_session)
POLICY = "nv7-v1"
MAX_SOURCES = 8
MAX_PASSAGES = 120
REFERENCE_HEADING = re.compile(r"(?im)^\s*(?:tài liệu tham khảo|references|bibliography)\s*$")
TEMPLATE_LINES = {
    "trường đại học đồng tháp", "khoa công nghệ và kỹ thuật", "khóa luận tốt nghiệp",
    "cộng hòa xã hội chủ nghĩa việt nam", "độc lập - tự do - hạnh phúc", "mục lục",
}


def enqueue(session, version_id):
    session.execute(insert(m.ReportSimilarityJob).values(version_id=version_id)
                    .on_conflict_do_nothing(index_elements=["version_id"]))


def passages(sections):
    result = []
    references = False
    for label, raw, _ in sections:
        lines = []
        for line in raw.splitlines():
            if REFERENCE_HEADING.fullmatch(line):
                references = True
            if not references and line.strip().casefold() not in TEMPLATE_LINES:
                lines.append(line)
        words = report_similarity.WORDS.findall(unicodedata.normalize("NFC", " ".join(lines)))
        for start in range(0, max(0, len(words) - 11), 45):
            window = words[start:start + 60]
            result.append((label, " ".join(window)))
    return result[:MAX_PASSAGES], len(result) > MAX_PASSAGES


def passage_matches(left, right):
    right_grams = [report_similarity.grams(text) for _, text in right]
    found = {}
    for i, (left_label, text) in enumerate(left):
        grams = report_similarity.grams(text)
        if not right_grams:
            break
        j = max(range(len(right)), key=lambda j: len(grams & right_grams[j]))
        if len(grams & right_grams[j]) < 5:
            continue
        right_label, other = right[j]
        left_tokens, right_tokens = text.split(), other.split()
        match = SequenceMatcher(None, text.casefold().split(), other.casefold().split(), autojunk=False).find_longest_match()
        if match.size >= 9:
            found[i] = (match.size, dict(
                kind="TEXT", left=left_label, right=right_label,
                left_excerpt=" ".join(left_tokens[match.a:match.a + match.size]),
                right_excerpt=" ".join(right_tokens[match.b:match.b + match.size]),
            ))
    pending = [i for i in range(len(left)) if i not in found]
    for index, j, score in nearest_passages([left[i][1] for i in pending], [text for _, text in right]):
        i = pending[index]
        left_label, text = left[i]
        right_label, other = right[j]
        # A high semantic score alone is common between independently written reports on one subject.
        if score >= 0.78 and len(terms(text) & terms(other)) >= 4:
            found[i] = (score, dict(kind="SEMANTIC", left=left_label, right=right_label,
                                   left_excerpt=text, right_excerpt=other))
    ordered = sorted(found.values(), key=lambda entry: -entry[0])
    unique = {}
    for _, match in ordered:
        key = (match["left"], match["right"], match["left_excerpt"], match["right_excerpt"])
        unique.setdefault(key, match)
    return list(unique.values())[:8]


def _extract(session, file, version, scanner, deadline):
    path = documents.stored_download(session, version).path
    return report_similarity.extract(Path(path), Path(file.original_name).suffix.lower(), scanner, deadline)


def compare_archives(session, version, thesis):
    deadline = monotonic() + 55
    scanner = report_similarity.ocr_command()
    file = session.get(m.StoredFile, version.stored_file_id)
    left_raw = _extract(session, file, version, scanner, deadline)
    left, truncated = passages(left_raw["text"])
    warnings = sorted(left_raw["warnings"])
    if truncated:
        warnings.append(f"Chỉ đối chiếu {MAX_PASSAGES} đoạn đầu đủ độ dài của bản nộp.")
    if not left:
        warnings.append("Bản nộp chưa có đoạn văn đủ dài có thể đọc để đối chiếu.")
    query = archive_search.live_archives().where(
        m.Thesis.department_id == thesis.department_id, m.Thesis.id != thesis.id,
    ).order_by(m.ThesisArchiveVersion.decided_at.desc().nulls_last(), m.ThesisArchiveVersion.id)
    candidates = list(session.execute(query))
    keywords = terms(thesis.current_title)
    candidates.sort(key=lambda row: -lexical(keywords, row[0].snapshot.get("title") or row[1].current_title))
    entries = []
    for archive, _, _, source in candidates[:MAX_SOURCES]:
        if not left or monotonic() >= deadline:
            break
        try:
            raw = _extract(session, source, SimpleNamespace(stored_file_id=source.id, content_sha256=source.sha256,
                           download_label="Ban-luu", download_identity=str(archive.id)), scanner, deadline)
            right, limited = passages(raw["text"])
            entries.append(dict(source_id=str(archive.id), matches=passage_matches(left, right),
                                read=bool(right), partial=not right or limited or bool(raw["warnings"])))
        except (HTTPException, OSError, ValueError, RuntimeError) as exc:
            log.info("Archive unavailable for comparison (%s)", type(exc).__name__)
            entries.append(dict(source_id=str(archive.id), matches=[], read=False, partial=True))
    return dict(policy=POLICY, warnings=warnings, sources=entries)


def process_next():
    """Hold only the queue row while processing. A stopped worker leaves the job claimable."""
    with worker_session() as session, session.begin():
        job = session.scalar(select(m.ReportSimilarityJob).where(
            m.ReportSimilarityJob.state == "PENDING", m.ReportSimilarityJob.available_at <= func.now(),
        ).order_by(m.ReportSimilarityJob.available_at, m.ReportSimilarityJob.version_id)
            .limit(1).with_for_update(skip_locked=True))
        if job is None:
            return False
        try:
            with session.begin_nested():
                version = session.get(m.DocumentVersion, job.version_id)
                doc = session.get(m.Document, version.document_id)
                thesis = session.get(m.Thesis, doc.thesis_id)
                job.result = compare_archives(session, version, thesis)
                job.state = "DONE"
        except Exception as exc:
            log.warning("Report comparison could not complete (%s)", type(exc).__name__)
            job.attempts += 1
            job.state = "FAILED" if job.attempts == 3 else "PENDING"
            job.available_at = now() + timedelta(seconds=30 * job.attempts)
        return True


def _checked_version(session, user, thesis_id, doc_id, version_id):
    thesis_access(session, user, thesis_id, action="document:view")
    doc = documents.document(session, thesis_id, doc_id, user=user)
    version = session.get(m.DocumentVersion, version_id)
    if doc.document_type != "REPORT" or version is None or version.document_id != doc.id:
        raise HTTPException(404, "Không tìm thấy phiên bản cuốn báo cáo trong hồ sơ.")
    return version


def status(session, user, thesis_id, doc_id, version_id):
    _checked_version(session, user, thesis_id, doc_id, version_id)
    job = session.get(m.ReportSimilarityJob, version_id)
    base = dict(state=job.state if job else "NOT_REQUESTED", policy=POLICY, warnings=[], checked_sources=0, matches=[])
    if not job or job.state != "DONE" or not job.result:
        return base
    result = job.result
    sources = {UUID(row["source_id"]): row for row in result["sources"]}
    target = session.get(m.Thesis, thesis_id)
    authorized, _ = thesis_archive.listing_scope(session, user)
    visible = archive_search.live_archives().where(
        authorized, m.Thesis.department_id == target.department_id, m.Thesis.id != target.id,
    ).order_by(m.ThesisArchiveVersion.id)
    missed_visible_source = False
    for version, thesis, _, _ in session.execute(visible):
        if not thesis_archive.access(session, user, thesis).can_view:
            continue
        if version.id not in sources:
            missed_visible_source = True
            continue
        source = sources[version.id]
        base["checked_sources"] += int(source["read"])
        if source["partial"]:
            base["warnings"].append("Một nguồn được phép xem chỉ đọc được một phần hoặc chưa đọc được.")
        for match in source["matches"]:
            base["matches"].append({**match, "archive_id": version.id, "archive_number": version.version_no,
                                    "thesis_id": thesis.id, "source_title": version.snapshot.get("title") or thesis.current_title})
    base["matches"] = sorted(base["matches"], key=lambda row: row["kind"] != "TEXT")[:24]
    base["warnings"] = list(dict.fromkeys(result["warnings"] + base["warnings"]))
    if missed_visible_source:
        base["warnings"].append("Lượt này chưa đối chiếu hết các nguồn bạn có quyền xem trong bộ môn.")
    base["policy"] = result["policy"]
    return base


def request_check(session, user, thesis_id, doc_id, version_id):
    version = _checked_version(session, user, thesis_id, doc_id, version_id)
    file = session.get(m.StoredFile, version.stored_file_id)
    documents.require_clean(file, "đối chiếu báo cáo")
    job = session.get(m.ReportSimilarityJob, version_id)
    if job and job.state == "FAILED":
        session.execute(update(m.ReportSimilarityJob).where(
            m.ReportSimilarityJob.version_id == version_id, m.ReportSimilarityJob.state == "FAILED",
        ).values(state="PENDING", attempts=0, available_at=now()))
    elif not job:
        enqueue(session, version_id)
    session.commit()
    return status(session, user, thesis_id, doc_id, version_id)
