from flask import redirect, url_for, request, flash
from flask_admin import Admin, AdminIndexView, expose
from flask_admin.contrib.sqla import ModelView
from flask_login import current_user, login_user, logout_user

from app.extensions import db
from app.models.admin_user import AdminUser
from app.models.issue import Issue


class SecureAdminIndexView(AdminIndexView):
    @expose('/')
    def index(self):
        if not current_user.is_authenticated:
            return redirect(url_for('.login'))
        return super().index()

    @expose('/login', methods=['GET', 'POST'])
    def login(self):
        if current_user.is_authenticated:
            return redirect(url_for('.index'))

        if request.method == 'POST':
            username = request.form.get('username', '').strip()
            password = request.form.get('password', '')
            user = AdminUser.query.filter_by(username=username).first()
            if user and user.is_active and user.check_password(password):
                login_user(user)
                return redirect(url_for('.index'))
            flash('Invalid username or password.', 'danger')

        return self.render('admin/login.html')

    @expose('/logout')
    def logout(self):
        logout_user()
        return redirect(url_for('.login'))


class SecureModelView(ModelView):
    def is_accessible(self):
        return current_user.is_authenticated

    def inaccessible_callback(self, name, **kwargs):
        return redirect(url_for('admin.login'))


class IssueAdminView(SecureModelView):
    column_list = ('id', 'issue_type', 'status', 'road', 'area', 'pincode',
                   'latitude', 'longitude', 'created_at')
    column_searchable_list = ('road', 'area', 'pincode', 'description')
    column_filters = ('issue_type', 'status', 'area', 'pincode')
    column_default_sort = ('created_at', True)
    form_excluded_columns = ('created_at',)
    can_export = True
    page_size = 50


class AdminUserView(SecureModelView):
    column_list = ('username', 'email', 'is_active')
    column_searchable_list = ('username', 'email')
    form_excluded_columns = ('password_hash',)

    def on_model_change(self, form, model, is_created):
        raw_pw = getattr(form, 'password', None)
        if raw_pw and raw_pw.data:
            model.set_password(raw_pw.data)


def init_admin(app):
    admin = Admin(
        app,
        name='MapSomething Admin',
        template_mode='bootstrap4',
        index_view=SecureAdminIndexView(),
    )
    admin.add_view(IssueAdminView(Issue, db.session, name='Issues'))
    admin.add_view(AdminUserView(AdminUser, db.session, name='Admin Users'))
