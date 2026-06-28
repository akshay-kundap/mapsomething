import json

from flask import Blueprint, jsonify, request
from werkzeug.exceptions import HTTPException

from app.services.issue_service import (
    VALID_STATUSES, VALID_TYPES,
    get_all_issues, get_issues, get_issue_or_404,
    create_issue, update_issue, update_issue_status, delete_issue,
)

# ── Legacy blueprint — keeps /notes working for the existing frontend ─────────
issues_bp = Blueprint('issues', __name__)

# ── REST API blueprint — mounted at /api by the app factory ───────────────────
api_issues_bp = Blueprint('api_issues', __name__)


# ── Shared helpers ────────────────────────────────────────────────────────────

def _err(message: str, code: int = 400, details: dict | None = None):
    body = {'error': message}
    if details:
        body['details'] = details
    return jsonify(body), code


def _parse_body() -> tuple[dict, None] | tuple[None, tuple]:
    """Accept JSON or multipart/form-data, normalise to a plain dict."""
    if request.is_json:
        data = request.get_json(silent=True)
        if data is None:
            return None, _err('Invalid JSON body')
        return data, None

    data = request.form.to_dict()
    path_raw = data.pop('path', '')
    if path_raw:
        try:
            data['path'] = json.loads(path_raw)
        except (json.JSONDecodeError, ValueError):
            return None, _err('path must be valid JSON')
    return data, None


def _normalise(data: dict) -> dict:
    """Map API field names → service field names (lat/lng/type/text)."""
    return {
        'lat':     data.get('latitude')    or data.get('lat'),
        'lng':     data.get('longitude')   or data.get('lng'),
        'type':    data.get('issue_type')  or data.get('type', ''),
        'text':    data.get('description') or data.get('text', ''),
        'road':    data.get('road', ''),
        'area':    data.get('area', ''),
        'pincode': data.get('pincode', ''),
        'path':    data.get('path'),
    }


# ── 404 → JSON for every route inside this blueprint ─────────────────────────
@api_issues_bp.errorhandler(HTTPException)
def handle_http(e: HTTPException):
    return jsonify({'error': e.description}), e.code


@issues_bp.route('/notes', methods=['GET'])
def get_notes():
    return jsonify([i.to_dict() for i in get_all_issues()])


@issues_bp.route('/notes', methods=['POST'])
def add_note():
    path_raw = request.form.get('path', '')
    form_data = {
        'lat':     request.form['lat'],
        'lng':     request.form['lng'],
        'type':    request.form.get('type', '').strip(),
        'path':    json.loads(path_raw) if path_raw else None,
        'road':    request.form.get('road', ''),
        'area':    request.form.get('area', ''),
        'pincode': request.form.get('pincode', ''),
        'text':    request.form.get('text', ''),
    }
    issue = create_issue(form_data, file=request.files.get('image'))
    return jsonify(issue.to_dict()), 201


@issues_bp.route('/notes/<note_id>', methods=['PUT'])
def update_note(note_id):
    issue = get_issue_or_404(note_id)
    path_raw = request.form.get('path', '')
    form_data = {
        'path':         json.loads(path_raw) if path_raw else None,
        'road':         request.form.get('road', ''),
        'area':         request.form.get('area', ''),
        'pincode':      request.form.get('pincode', ''),
        'text':         request.form.get('text', ''),
        'remove_image': request.form.get('remove_image') == 'true',
    }
    issue = update_issue(issue, form_data, file=request.files.get('image'))
    return jsonify(issue.to_dict()), 200


@issues_bp.route('/notes/<note_id>', methods=['DELETE'])
def delete_note(note_id):
    issue = get_issue_or_404(note_id)
    delete_issue(issue)
    return '', 204


@issues_bp.route('/notes/<note_id>/status', methods=['PATCH'])
def update_note_status(note_id):
    issue = get_issue_or_404(note_id)
    body = request.get_json(silent=True) or {}
    new_status = body.get('status', '').strip()
    if new_status not in VALID_STATUSES:
        return _err(f'Invalid status. Allowed: {", ".join(sorted(VALID_STATUSES))}')
    return jsonify(update_issue_status(issue, new_status).to_dict()), 200


# ── /api/issues routes ────────────────────────────────────────────────────────

@api_issues_bp.route('/issues', methods=['GET'])
def list_issues():
    """
    GET /api/issues
    Query params:
      status  — open | in_review | resolved
      type    — bad_road | pothole
      limit   — default 50, max 200
      offset  — default 0
    """
    status     = request.args.get('status')
    issue_type = request.args.get('type')

    try:
        limit  = min(int(request.args.get('limit', 50)), 200)
        offset = max(int(request.args.get('offset', 0)), 0)
    except ValueError:
        return _err('limit and offset must be integers')

    if status and status not in VALID_STATUSES:
        return _err(f'Invalid status. Allowed: {", ".join(sorted(VALID_STATUSES))}')
    if issue_type and issue_type not in VALID_TYPES:
        return _err(f'Invalid type. Allowed: {", ".join(sorted(VALID_TYPES))}')

    issues, total = get_issues(status=status, issue_type=issue_type, limit=limit, offset=offset)
    resp = jsonify({
        'data':   [i.to_dict() for i in issues],
        'total':  total,
        'limit':  limit,
        'offset': offset,
    })
    resp.headers['X-Total-Count'] = total
    return resp


@api_issues_bp.route('/issues', methods=['POST'])
def create_issue_api():
    """
    POST /api/issues
    Body (JSON or multipart):
      latitude*   float
      longitude*  float
      issue_type  bad_road | pothole
      description string
      road        string
      area        string
      pincode     string
      path        JSON array of {lat, lng} points
    File (multipart only):
      image
    """
    data, err = _parse_body()
    if err:
        return err

    form_data = _normalise(data)

    if not form_data['lat'] or not form_data['lng']:
        return _err('latitude and longitude are required', 400,
                    {'missing': [f for f in ('latitude', 'longitude') if not data.get(f)]})

    if form_data['type'] and form_data['type'] not in VALID_TYPES:
        return _err(f'Invalid issue_type. Allowed: {", ".join(sorted(VALID_TYPES))}')

    try:
        float(form_data['lat'])
        float(form_data['lng'])
    except (TypeError, ValueError):
        return _err('latitude and longitude must be numeric')

    issue = create_issue(form_data, file=request.files.get('image'))
    return jsonify(issue.to_dict()), 201


@api_issues_bp.route('/issues/<issue_id>', methods=['GET'])
def get_issue_api(issue_id):
    """GET /api/issues/<id>"""
    return jsonify(get_issue_or_404(issue_id).to_dict())


@api_issues_bp.route('/issues/<issue_id>', methods=['PUT'])
def update_issue_api(issue_id):
    """
    PUT /api/issues/<id>
    Same body shape as POST (all fields optional).
    """
    issue = get_issue_or_404(issue_id)
    data, err = _parse_body()
    if err:
        return err
    issue = update_issue(issue, _normalise(data), file=request.files.get('image'))
    return jsonify(issue.to_dict()), 200


@api_issues_bp.route('/issues/<issue_id>/status', methods=['PATCH'])
def patch_status(issue_id):
    """
    PATCH /api/issues/<id>/status
    Body: {"status": "in_review"}
    """
    issue = get_issue_or_404(issue_id)
    body  = request.get_json(silent=True) or {}
    new_status = body.get('status', '').strip()

    if not new_status:
        return _err('status is required')
    if new_status not in VALID_STATUSES:
        return _err(f'Invalid status. Allowed: {", ".join(sorted(VALID_STATUSES))}')

    return jsonify(update_issue_status(issue, new_status).to_dict()), 200


@api_issues_bp.route('/issues/<issue_id>', methods=['DELETE'])
def delete_issue_api(issue_id):
    """DELETE /api/issues/<id>"""
    delete_issue(get_issue_or_404(issue_id))
    return '', 204
