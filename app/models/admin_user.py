import uuid

from flask_login import UserMixin
from werkzeug.security import generate_password_hash, check_password_hash

from app.extensions import db


class AdminUser(UserMixin, db.Model):
    __tablename__ = 'admin_users'

    id       = db.Column(db.String(32), primary_key=True, default=lambda: uuid.uuid4().hex)
    username = db.Column(db.String(80), unique=True, nullable=False)
    email    = db.Column(db.String(255), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    is_active = db.Column(db.Boolean, nullable=False, default=True)

    def set_password(self, password: str) -> None:
        self.password_hash = generate_password_hash(password)

    def check_password(self, password: str) -> bool:
        return check_password_hash(self.password_hash, password)

    def __repr__(self) -> str:
        return f'<AdminUser {self.username}>'
