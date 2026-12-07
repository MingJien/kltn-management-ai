"""Queue one similarity check per submitted report version."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "20261207_0036"
down_revision = "20261203_0035"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "report_similarity_job",
        sa.Column("version_id", UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("state", sa.String(12), server_default="PENDING", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("result", JSONB()),
        sa.PrimaryKeyConstraint("version_id"),
        sa.ForeignKeyConstraint(["version_id"], ["document_version.id"], ondelete="CASCADE"),
        sa.CheckConstraint("state IN ('PENDING','DONE','FAILED')", name="state"),
        sa.CheckConstraint("attempts BETWEEN 0 AND 3", name="attempts"),
    )
    op.create_index("ix_report_similarity_job_queue", "report_similarity_job", ["state", "available_at"])


def downgrade():
    op.drop_table("report_similarity_job")
