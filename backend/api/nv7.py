from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator

from backend.api.dependencies import current_user, get_session
from backend.services import recommendations, report_checks

router = APIRouter(prefix="/api/v1", tags=["Hỗ trợ tìm kiếm và đối chiếu KLTN"])


class TopicPreferences(BaseModel):
    round_id: UUID
    interests: str = Field(default="", max_length=500)
    skills: str = Field(default="", max_length=300)

    @field_validator("interests", "skills")
    @classmethod
    def trim(cls, value):
        return value.strip()

    @model_validator(mode="after")
    def required_preferences(self):
        if not (self.interests or self.skills):
            raise ValueError("Nhập hướng quan tâm hoặc kỹ năng để nhận gợi ý.")
        return self


class TopicSuggestion(BaseModel):
    id: UUID
    code: str
    title: str
    reasons: list[str]


class ReportMatch(BaseModel):
    kind: Literal["TEXT", "SEMANTIC"]
    left: str
    right: str
    left_excerpt: str
    right_excerpt: str
    archive_id: UUID
    archive_number: int
    thesis_id: UUID
    source_title: str


class ReportCheck(BaseModel):
    state: Literal["NOT_REQUESTED", "PENDING", "DONE", "FAILED"]
    policy: str
    warnings: list[str]
    checked_sources: int
    matches: list[ReportMatch]


@router.post("/ai/topic-recommendations", response_model=list[TopicSuggestion])
def topic_recommendations(data: TopicPreferences, user=Depends(current_user), session=Depends(get_session)):
    return recommendations.suggest_topics(session, user, data.round_id, data.interests, data.skills)


CHECK_PATH = "/theses/{thesis_id}/documents/{document_id}/versions/{version_id}/similarity"


@router.get(CHECK_PATH, response_model=ReportCheck)
def report_check(thesis_id: UUID, document_id: UUID, version_id: UUID,
                 user=Depends(current_user), session=Depends(get_session)):
    return report_checks.status(session, user, thesis_id, document_id, version_id)


@router.post(CHECK_PATH, response_model=ReportCheck, status_code=202)
def start_report_check(thesis_id: UUID, document_id: UUID, version_id: UUID,
                       user=Depends(current_user), session=Depends(get_session)):
    return report_checks.request_check(session, user, thesis_id, document_id, version_id)
