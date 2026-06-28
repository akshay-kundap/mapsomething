import uuid
from datetime import datetime

from app.extensions import db


class Issue(db.Model):
    __tablename__ = 'issues'

    id          = db.Column(db.String(32), primary_key=True, default=lambda: uuid.uuid4().hex)
    issue_type  = db.Column(db.String(20),  nullable=True)   # bad_road | pothole | unwanted_banner | None
    latitude    = db.Column(db.Float,       nullable=False)
    longitude   = db.Column(db.Float,       nullable=False)
    description = db.Column(db.Text,        nullable=False, default='')
    road        = db.Column(db.String(255), nullable=False, default='')
    area        = db.Column(db.String(255), nullable=False, default='')
    pincode     = db.Column(db.String(20),  nullable=False, default='')
    path        = db.Column(db.JSON,        nullable=True)   # polyline points for bad_road
    image_url   = db.Column(db.String(512), nullable=True)
    status       = db.Column(db.String(20),  nullable=False, default='open')  # open | in_review | resolved
    created_at   = db.Column(db.DateTime,    nullable=False, default=datetime.utcnow)
    updated_at   = db.Column(db.DateTime,    nullable=True,  onupdate=datetime.utcnow)
    issue_fix_ts = db.Column(db.DateTime,    nullable=True)

    def to_dict(self) -> dict:
        """Return a dict that matches the shape the frontend JS expects."""
        return {
            'id':           self.id,
            'lat':          self.latitude,
            'lng':          self.longitude,
            'type':         self.issue_type,
            'path':         self.path,
            'road':         self.road,
            'area':         self.area,
            'pincode':      self.pincode,
            'text':         self.description,
            'image_url':    self.image_url,
            'status':       self.status,
            'created_at':   self.created_at.isoformat() if self.created_at else None,
            'updated_at':   self.updated_at.isoformat() if self.updated_at else None,
            'issue_fix_ts': self.issue_fix_ts.isoformat() if self.issue_fix_ts else None,
        }

    def __repr__(self) -> str:
        return f'<Issue {self.id} {self.issue_type} {self.status}>'
