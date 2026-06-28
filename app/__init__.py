import os
import click
from flask import Flask
from app.config import config_by_name


def create_app(config_name: str | None = None) -> Flask:
    if config_name is None:
        config_name = os.getenv('FLASK_ENV', 'development')

    app = Flask(__name__)
    app.config.from_object(config_by_name.get(config_name, config_by_name['default']))

    _init_extensions(app)
    _register_blueprints(app)
    _register_cli(app)

    return app


def _init_extensions(app: Flask) -> None:
    from app.extensions import db, migrate, jwt, cors, login_manager
    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)
    cors.init_app(app, resources={r"/api/*": {
        "origins":  app.config['CORS_ORIGINS'],
        "methods":  ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization", "X-Requested-With"],
        "expose_headers": ["X-Total-Count"],
        "max_age": 600,
    }})

    login_manager.login_view = 'admin.login'
    login_manager.init_app(app)

    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

    # Import models so Flask-Migrate can detect them for autogenerate.
    with app.app_context():
        from app.models import Issue, AdminUser  # noqa: F401

        @login_manager.user_loader
        def load_user(user_id):
            return AdminUser.query.get(user_id)

    from app.admin.views import init_admin
    init_admin(app)


def _register_blueprints(app: Flask) -> None:
    from app.routes.main import main_bp
    from app.routes.api.issues import issues_bp, api_issues_bp

    app.register_blueprint(main_bp)
    app.register_blueprint(issues_bp)                         # /notes  (legacy frontend)
    app.register_blueprint(api_issues_bp, url_prefix='/api')  # /api/issues  (REST API)


def _register_cli(app: Flask) -> None:
    @app.cli.command('create-admin')
    @click.option('--username', prompt=True)
    @click.option('--email', prompt=True)
    @click.option('--password', prompt=True, hide_input=True, confirmation_prompt=True)
    def create_admin(username, email, password):
        """Create an admin user."""
        from app.extensions import db
        from app.models.admin_user import AdminUser

        if AdminUser.query.filter_by(username=username).first():
            click.echo(f'Error: username "{username}" already exists.')
            return

        user = AdminUser(username=username, email=email)
        user.set_password(password)
        db.session.add(user)
        db.session.commit()
        click.echo(f'Admin user "{username}" created successfully.')
