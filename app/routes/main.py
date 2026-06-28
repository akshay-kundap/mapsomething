import os
from flask import Blueprint, render_template, current_app

main_bp = Blueprint('main', __name__)


def _read_start_lines() -> list[str]:
    # First non-empty line is the intro paragraph shown below the title; each
    # remaining non-empty line becomes one bullet point in the welcome modal.
    path = os.path.join(current_app.root_path, 'static', 'start_message.txt')
    try:
        with open(path, encoding='utf-8') as f:
            return [line.strip() for line in f if line.strip()]
    except OSError:
        return []


@main_bp.route('/')
def index():
    lines = _read_start_lines()
    return render_template(
        'index.html',
        google_maps_api_key=current_app.config['GOOGLE_MAPS_API_KEY'],
        start_intro=lines[0] if lines else '',
        start_messages=lines[1:],
    )
