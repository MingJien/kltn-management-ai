"""Search current archive versions using the same resource permissions as the repository."""
from sqlalchemy import select

from backend.ai.ranking import MAX_SEMANTIC_CANDIDATES, lexical, reciprocal_ranks, semantic_scores, terms
from backend.db.models import entities as m
from backend.services import thesis_archive
from backend.services.faculty_pool import normalize


def live_archives():
    archive = m.ThesisArchiveVersion
    newer = m.ThesisArchiveVersion.__table__.alias("newer_archive")
    return (
        select(archive, m.Thesis, m.Topic, m.StoredFile)
        .join(m.Thesis, m.Thesis.id == archive.thesis_id)
        .join(m.Topic, m.Topic.id == m.Thesis.topic_id)
        .join(m.StoredFile, m.StoredFile.id == archive.file_id)
        .where(archive.state == "ACCEPTED", m.StoredFile.scan_state == "CLEAN",
               thesis_archive.visible_condition(),
               ~select(newer.c.id).where(newer.c.thesis_id == archive.thesis_id,
                                         newer.c.version_no > archive.version_no).exists())
    )


def similar(session, user, query, limit):
    authorized, _ = thesis_archive.listing_scope(session, user)
    # Recheck the same resource authorization used by detail and file endpoints.
    rows = [
        (version, thesis, topic)
        for version, thesis, topic, _ in session.execute(live_archives().where(authorized)
            .order_by(m.ThesisArchiveVersion.decided_at.desc().nulls_last(), m.ThesisArchiveVersion.id))
        if thesis_archive.access(session, user, thesis).can_view
    ]
    entries = {}
    keywords = terms(query)
    normalized_query = " ".join(normalize(query).split())
    for version, thesis, topic in rows:
        snapshot = thesis_archive.normalized_identity(version.snapshot)
        title = snapshot.get("title") or thesis.current_title
        code = snapshot.get("topic_code") or topic.code
        description = (topic.description or "")[:1200]
        metadata = f"{title} {description}"
        exact = normalized_query in {normalize(code), normalize(title)}
        score = lexical(keywords, f"{code} {title}") * 2 + lexical(keywords, description)
        entries[version.id] = (version, thesis, title, code, metadata, exact, score)

    ordered = sorted(entries, key=lambda key: (not entries[key][5], -entries[key][6]))
    text_ids = [key for key in ordered if entries[key][5] or entries[key][6] > 0][:40]
    semantic_ids = ordered[:MAX_SEMANTIC_CANDIDATES]
    semantic = dict(zip(semantic_ids, semantic_scores(query, [entries[key][4] for key in semantic_ids])))
    semantic_ids = sorted((key for key in semantic if semantic[key] >= 0.48), key=lambda key: -semantic[key])[:40]
    ranks = reciprocal_ranks(text_ids, semantic_ids)
    result = []
    for key in sorted(ranks, key=lambda key: (not entries[key][5], -ranks[key], str(key)))[:limit]:
        version, thesis, title, code, _, _, _ = entries[key]
        result.append(dict(source_id=str(thesis.id), source_type="THESIS", origin_type="MANAGED_THESIS",
                           title=title, score=ranks[key], provenance="Kho khóa luận nội bộ",
                           source_ref=code, source_url=None, source_version=str(version.version_no),
                           representation="TOPIC", excerpt=title))
    return result
