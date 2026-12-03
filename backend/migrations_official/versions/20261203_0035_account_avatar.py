"""Store an account avatar independently of published lecturer profiles."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "20261203_0035"
down_revision = "20261119_0034"
branch_labels = depends_on = None


def upgrade():
    op.add_column("user_account", sa.Column("avatar_file_id", UUID(as_uuid=True)))
    op.create_foreign_key("fk_user_account_avatar_file_id_stored_file", "user_account", "stored_file",
                          ["avatar_file_id"], ["id"], ondelete="RESTRICT")


def downgrade():
    op.drop_constraint("fk_user_account_avatar_file_id_stored_file", "user_account", type_="foreignkey")
    op.drop_column("user_account", "avatar_file_id")
