from collections import defaultdict

from fastapi import HTTPException
from sqlalchemy import func, select

from backend.ai.ranking import MAX_SEMANTIC_CANDIDATES, lexical, semantic_scores, terms
from backend.db.models import entities as m
from backend.services import faculty_pool, registration, topics
from backend.services.advisor_capacity import require_capacity

OPEN_GROUP_STATES = ("DRAFT", "RETURNED", "SUBMITTED", "LECTURER_ACCEPTED", "FINALIZED")


def suggest_topics(session, user, round_id, interests, skills):
    if user.base_role != "STUDENT":
        raise HTTPException(403, "Chỉ sinh viên có thể dùng gợi ý đề tài để đăng ký.")
    student = registration.profile(session, user, "STUDENT")
    if round_id not in {row.id for row in topics.open_rounds(session)}:
        return []
    if not registration.confirmed_student_ids(session, round_id, [student.id]):
        return []
    if session.scalar(select(m.ThesisWithdrawalRequest.id).where(
        m.ThesisWithdrawalRequest.student_id == student.id, m.ThesisWithdrawalRequest.state == "RECORDED"
    ).limit(1)) or session.scalar(select(m.RegistrationMember.id).where(
        m.RegistrationMember.student_id == student.id, m.RegistrationMember.round_id == round_id,
        m.RegistrationMember.active.is_(True)
    ).limit(1)):
        return []

    rows = session.scalars(select(m.Topic).where(
        m.Topic.round_id == round_id, m.Topic.department_id == student.department_id,
        m.Topic.state == "APPROVED", m.Topic.archived_at.is_(None),
    ).order_by(m.Topic.code)).all()
    ids = [row.id for row in rows]
    group = m.TopicRegistration
    member = m.RegistrationMember
    groups = defaultdict(list)
    for topic_id, status, size in session.execute(
        select(group.topic_id, group.state, func.count(member.id))
        .outerjoin(member, (member.registration_id == group.id) & member.active.is_(True))
        .where(group.topic_id.in_(ids), group.state.in_(OPEN_GROUP_STATES)).group_by(group.id)
    ):
        groups[topic_id].append((status, size))
    requirements = defaultdict(list)
    for item in session.scalars(select(m.TopicRequirement).where(
        m.TopicRequirement.topic_id.in_(ids), m.TopicRequirement.requirement_type.in_(("SKILL", "TECHNOLOGY", "KNOWLEDGE")),
    ).order_by(m.TopicRequirement.id)):
        if item.value_text:
            requirements[item.topic_id].append(item.value_text)
    fallback = dict(session.execute(select(m.LecturerProfile.user_id, m.LecturerProfile.id)
        .where(m.LecturerProfile.user_id.in_([row.proposer_user_id for row in rows
                                             if row.proposer_type == "LECTURER" and not row.receiving_lecturer_id]))).all())
    faculty = {row.id for row in faculty_pool.lecturer_choices(session, student.department_id)}
    available = {}
    interest_terms, skill_terms = terms(interests), terms(skills)
    candidates = []
    for row in rows:
        current = groups[row.id]
        if len(current) > 1 or (current and (current[0][0] in {"LECTURER_ACCEPTED", "FINALIZED"}
                                             or current[0][1] >= row.max_students)):
            continue
        receiver = row.receiving_lecturer_id or fallback.get(row.proposer_user_id)
        if receiver not in faculty:
            continue
        if receiver not in available:
            available[receiver] = has_capacity(session, receiver)
        if not available[receiver]:
            continue
        content = f"{row.current_title} {(row.description or '')[:1200]}"
        matches = [label for label in requirements[row.id] if terms(label) and terms(label) <= skill_terms]
        candidates.append((row, content, matches, lexical(interest_terms, content)))

    # Prefer an interest match even when a keyword happens to match a different topic's technology.
    candidates.sort(key=lambda entry: (-entry[3], -len(entry[2]), entry[0].code))
    batch = candidates[:MAX_SEMANTIC_CANDIDATES]
    semantic = semantic_scores(interests, [entry[1] for entry in batch])
    ranked = []
    for i, (row, _, matches, exact) in enumerate(candidates):
        meaning = semantic[i] if i < len(semantic) and semantic[i] >= 0.48 else 0.0
        if not exact and not meaning and not matches:
            continue
        reasons = []
        if exact:
            reasons.append("Mô tả có từ khóa trùng với hướng quan tâm.")
        elif meaning:
            reasons.append("Mô tả gần với hướng quan tâm.")
        if matches:
            reasons.append("Kỹ năng phù hợp với yêu cầu mong muốn: " + ", ".join(matches[:3]))
        rank = 2 * max(exact, meaning) + 0.3 * min(3, len(matches))
        ranked.append((rank, row.code, dict(id=row.id, code=row.code, title=row.current_title, reasons=reasons)))
    return [result for _, _, result in sorted(ranked, key=lambda item: (-item[0], item[1]))[:3]]


def has_capacity(session, lecturer_id):
    try:
        require_capacity(session, lecturer_id)
    except HTTPException as exc:
        if exc.status_code != 409:
            raise
        return False
    return True


def advisor_rank(session, department_id, text):
    lecturers = faculty_pool.lecturer_choices(session, department_id, text)
    signals = {row.id: faculty_pool.suggestion(row, text) for row in lecturers}
    lexical_matches = {identifier for identifier, signal in signals.items() if signal["recommended"]}
    labels = {}
    for row in lecturers:
        if row.profile_verified_at:
            for label in row.profile_data.get("specializations", []) + row.profile_data.get("research_interests", []):
                if isinstance(label, str) and label.strip():
                    labels.setdefault(label, []).append(row.id)
    batch = list(labels)[:MAX_SEMANTIC_CANDIDATES]
    best = {}
    for label, score in zip(batch, semantic_scores(text, batch)):
        if score < 0.57:
            continue
        for identifier in labels[label]:
            if score > best.get(identifier, 0):
                best[identifier] = score
                signal = signals[identifier]
                if identifier not in lexical_matches:
                    signal.update(recommended=True, recommendation_reasons=[label])
    result = [(row, has_capacity(session, row.id), signals[row.id]) for row in lecturers]
    return sorted(result, key=lambda item: (
        not item[1], not item[2]["recommended"],
        -len(item[2]["recommendation_reasons"]), -best.get(item[0].id, 0),
        item[0].department_id != department_id, faculty_pool.normalize(item[0].display_name), str(item[0].id)
    ))
