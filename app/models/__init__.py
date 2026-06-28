# Import all models here so Flask-Migrate can detect them automatically.
from app.models.issue import Issue          # noqa: F401
from app.models.admin_user import AdminUser  # noqa: F401
