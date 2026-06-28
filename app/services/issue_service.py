import os
import uuid
from datetime import datetime

from werkzeug.utils import secure_filename
from flask import current_app

from app.extensions import db
from app.models.issue import Issue


VALID_STATUSES = {'open', 'in_review', 'resolved'}
VALID_TYPES    = {'bad_road', 'pothole'}

# ── Queries ───────────────────────────────────────────────────────────────────

def get_all_issues() -> list[Issue]:
    """Return every issue (used by the legacy /notes frontend route)."""
    return Issue.query.order_by(Issue.created_at.desc()).all()


def get_issues(
    status: str | None = None,
    issue_type: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[Issue], int]:
    """Filterable, paginated query used by the REST API."""
    q = Issue.query
    if status:
        q = q.filter(Issue.status == status)
    if issue_type:
        q = q.filter(Issue.issue_type == issue_type)
    total  = q.count()
    issues = q.order_by(Issue.created_at.desc()).limit(limit).offset(offset).all()
    return issues, total


def get_issue_or_404(issue_id: str) -> Issue:
    return db.get_or_404(Issue, issue_id)


# ── Mutations ─────────────────────────────────────────────────────────────────

def create_issue(form_data: dict, file=None) -> Issue:
    issue = Issue(
        issue_type  = form_data.get('type') or None,
        latitude    = float(form_data['lat']),
        longitude   = float(form_data['lng']),
        description = form_data.get('text', '').strip(),
        road        = form_data.get('road', '').strip(),
        area        = form_data.get('area', '').strip(),
        pincode     = form_data.get('pincode', '').strip(),
        path        = form_data.get('path'),
    )
    if file and file.filename and allowed_file(file.filename):
        issue.image_url = save_image(file)

    db.session.add(issue)
    db.session.commit()
    return issue


def update_issue(issue: Issue, form_data: dict, file=None) -> Issue:
    if form_data.get('path') is not None:
        issue.path = form_data['path']
    issue.road        = form_data.get('road', '').strip()
    issue.area        = form_data.get('area', '').strip()
    issue.pincode     = form_data.get('pincode', '').strip()
    issue.description = form_data.get('text', '').strip()
    issue.updated_at  = datetime.utcnow()

    if form_data.get('remove_image'):
        delete_image(issue.image_url)
        issue.image_url = None

    if file and file.filename and allowed_file(file.filename):
        delete_image(issue.image_url)
        issue.image_url = save_image(file)

    db.session.commit()
    return issue


def delete_issue(issue: Issue) -> None:
    delete_image(issue.image_url)
    db.session.delete(issue)
    db.session.commit()


def update_issue_status(issue: Issue, new_status: str) -> Issue:
    now = datetime.utcnow()
    issue.status     = new_status
    issue.updated_at = now
    if new_status == 'resolved':
        issue.issue_fix_ts = now
    db.session.commit()
    return issue


# ── Image helpers ─────────────────────────────────────────────────────────────

def allowed_file(filename: str) -> bool:
    return (
        '.' in filename
        and filename.rsplit('.', 1)[1].lower() in current_app.config['ALLOWED_EXTENSIONS']
    )


def save_image(file) -> str:
    upload_folder = current_app.config['UPLOAD_FOLDER']
    os.makedirs(upload_folder, exist_ok=True)
    ext = os.path.splitext(secure_filename(file.filename))[1].lower()
    filename = f"{uuid.uuid4().hex}{ext}"
    file.save(os.path.join(upload_folder, filename))
    return f"/static/uploads/{filename}"


def delete_image(image_url: str | None) -> None:
    if not image_url:
        return
    filename = os.path.basename(image_url)
    full_path = os.path.join(current_app.config['UPLOAD_FOLDER'], filename)
    if os.path.exists(full_path):
        os.remove(full_path)
