// ui.js — modal (add/edit/submit), image helpers, start-up modal, delete confirmation.

import { state } from './state.js';
import { showError } from './util.js';
import { addNote, updateNote, deleteNote, bannerSvgHtml } from './notes.js';
import { clearFixedHighlight } from './map.js';

// ── Reverse geocode ───────────────────────────────────────────────────────────

function reverseGeocode(latLng) {
  return new Promise(resolve => {
    state.geocoder.geocode({ location: latLng }, (results, status) => {
      if (status !== 'OK' || !results[0]) { resolve({ road: '', area: '', pincode: '' }); return; }
      const comps = results[0].address_components;
      const get = (...types) => comps.find(c => types.some(t => c.types.includes(t)))?.long_name || '';
      resolve({
        road:    get('route'),
        area:    get('sublocality_level_1', 'sublocality', 'neighborhood', 'locality'),
        pincode: get('postal_code'),
      });
    });
  });
}

// ── Note modal ────────────────────────────────────────────────────────────────

export async function openModal(latLng, prefill = {}) {
  state.pendingLatLng   = latLng;
  state.editingNoteId   = null;
  state.pendingNoteType = prefill.type || null;

  if (prefill.modalTitleHtml) {
    document.getElementById('modal-title').innerHTML = prefill.modalTitleHtml;
  } else {
    document.getElementById('modal-title').textContent = prefill.modalTitle || 'Add Note';
  }
  document.getElementById('modal-coords').textContent =
    `${latLng.lat().toFixed(6)}, ${latLng.lng().toFixed(6)}`;
  document.getElementById('note-text').value    = prefill.text    || '';
  document.getElementById('note-road').value    = prefill.road    || '';
  document.getElementById('note-area').value    = prefill.area    || '';
  document.getElementById('note-pincode').value = prefill.pincode || '';
  document.getElementById('note-road').readOnly    = false;
  document.getElementById('note-area').readOnly    = false;
  document.getElementById('note-pincode').readOnly = false;
  document.getElementById('note-image').value   = '';
  document.getElementById('image-preview').style.display = 'none';
  document.getElementById('image-drop').style.display    = 'block';
  document.getElementById('remove-image').style.display  = 'none';
  document.getElementById('save-btn').disabled    = false;
  document.getElementById('save-btn').textContent = 'Save';
  document.getElementById('fix-btn').style.display = 'none';
  document.getElementById('modal-overlay').classList.add('open');
  setTimeout(() => document.getElementById('note-text').focus(), 100);

  const body = document.getElementById('modal-body');
  body.classList.add('geocoding');
  const { road, area, pincode } = await reverseGeocode(latLng);
  body.classList.remove('geocoding');
  if (!prefill.road)    document.getElementById('note-road').value    = road;
  if (!prefill.area)    document.getElementById('note-area').value    = area;
  if (!prefill.pincode) document.getElementById('note-pincode').value = pincode;
}

export function openEditModal(noteId) {
  const entry = state.noteMarkers[noteId];
  if (!entry) return;
  const note = entry.note;

  state.editingNoteId = noteId;
  state.pendingLatLng = new google.maps.LatLng(note.lat, note.lng);

  const typeNames = { bad_road: 'Bad Road', pothole: 'Pothole', unwanted_banner: 'Unwanted Banner' };
  const typeIcons = { bad_road: '🚧', pothole: '🕳️', unwanted_banner: bannerSvgHtml(15) };
  const icon  = (note.type && typeIcons[note.type]) || '📝';
  const label = note.type ? `Edit ${typeNames[note.type] || 'Issue'} Issue` : 'Edit Issue';
  document.getElementById('modal-title').innerHTML      = `${icon} ${label}`;
  document.getElementById('modal-coords').textContent   = `${note.lat.toFixed(6)}, ${note.lng.toFixed(6)}`;
  document.getElementById('note-road').value            = note.road    || '';
  document.getElementById('note-area').value            = note.area    || '';
  document.getElementById('note-pincode').value         = note.pincode || '';
  document.getElementById('note-text').value            = note.text    || '';
  document.getElementById('note-road').readOnly         = true;
  document.getElementById('note-area').readOnly         = true;
  document.getElementById('note-pincode').readOnly      = true;
  document.getElementById('save-btn').disabled          = false;
  document.getElementById('save-btn').textContent       = 'Save';

  const fixBtn = document.getElementById('fix-btn');
  fixBtn.style.display = 'block';
  if (note.status === 'resolved') {
    fixBtn.textContent = '✓ This issue is fixed';
    fixBtn.disabled = true;
  } else {
    fixBtn.textContent = 'This issue has been fixed';
    fixBtn.disabled = false;
  }

  if (note.image_url) {
    document.getElementById('image-preview').src          = note.image_url;
    document.getElementById('image-preview').style.display = 'block';
    document.getElementById('image-drop').style.display    = 'none';
    document.getElementById('remove-image').style.display  = 'block';
  } else {
    document.getElementById('image-preview').style.display = 'none';
    document.getElementById('image-drop').style.display    = 'block';
    document.getElementById('remove-image').style.display  = 'none';
  }
  document.getElementById('note-image').value = '';
  document.getElementById('modal-overlay').classList.add('open');
  setTimeout(() => document.getElementById('note-text').focus(), 100);
}

export function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  state.pendingLatLng   = null;
  state.editingNoteId   = null;
  state.pendingNoteType = null;
  state.pendingRoadPath = null;
}

document.getElementById('modal-overlay').addEventListener('click', e => {
  if (e.target === document.getElementById('modal-overlay')) closeModal();
});

export async function submitNote() {
  if (!state.pendingLatLng) return;
  const text    = document.getElementById('note-text').value.trim();
  const road    = document.getElementById('note-road').value.trim();
  const area    = document.getElementById('note-area').value.trim();
  const pincode = document.getElementById('note-pincode').value.trim();
  const file    = document.getElementById('note-image').files[0];

  if (!text && !file && !area && !road && !state.pendingNoteType) {
    showError('Add at least a note, photo, area, or road name.'); return;
  }

  const btn = document.getElementById('save-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';

  const fd = new FormData();
  fd.append('lat',     state.pendingLatLng.lat());
  fd.append('lng',     state.pendingLatLng.lng());
  if (state.pendingNoteType) fd.append('type', state.pendingNoteType);
  if (state.pendingRoadPath) fd.append('path', JSON.stringify(state.pendingRoadPath));
  fd.append('road',    road);
  fd.append('area',    area);
  fd.append('pincode', pincode);
  fd.append('text',    text);

  if (state.editingNoteId) {
    const existingNote    = state.noteMarkers[state.editingNoteId]?.note;
    const previewVisible  = document.getElementById('image-preview').style.display !== 'none';
    if (existingNote?.image_url && !previewVisible) fd.append('remove_image', 'true');
  }
  if (file) fd.append('image', file);

  try {
    const isEdit = !!state.editingNoteId;
    const url    = isEdit ? `/notes/${state.editingNoteId}` : '/notes';
    const method = isEdit ? 'PUT' : 'POST';

    const res   = await fetch(url, { method, body: fd });
    if (!res.ok) throw new Error();
    const saved = await res.json();

    if (isEdit) updateNote(saved);
    else        addNote(saved);

    if (saved.type === 'bad_road') clearFixedHighlight();
    closeModal();
  } catch {
    showError('Failed to save. Try again.');
    btn.disabled = false;
    btn.textContent = 'Save';
  }
}

export async function markIssueFixed() {
  if (!state.editingNoteId) return;
  const id  = state.editingNoteId;
  const btn = document.getElementById('fix-btn');
  btn.disabled = true;
  btn.textContent = 'Marking…';

  try {
    const res = await fetch(`/notes/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'resolved' }),
    });
    if (!res.ok) throw new Error();
    const saved = await res.json();
    updateNote(saved);
    closeModal();
  } catch {
    showError('Could not mark as fixed. Try again.');
    btn.disabled = false;
    btn.textContent = 'This issue has been fixed';
  }
}

// ── Image helpers ─────────────────────────────────────────────────────────────

export function previewImage(input) {
  if (!input.files[0]) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById('image-preview');
    img.src = e.target.result;
    img.style.display = 'block';
    document.getElementById('image-drop').style.display   = 'none';
    document.getElementById('remove-image').style.display = 'block';
  };
  reader.readAsDataURL(input.files[0]);
}

export function handleDrop(e) {
  e.preventDefault();
  document.getElementById('image-drop').classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) {
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('note-image');
    input.files = dt.files;
    previewImage(input);
  }
}

export function removeImage() {
  document.getElementById('note-image').value             = '';
  document.getElementById('image-preview').style.display  = 'none';
  document.getElementById('image-drop').style.display     = 'block';
  document.getElementById('remove-image').style.display   = 'none';
}

// ── Delete confirmation ───────────────────────────────────────────────────────

let deleteConfirmId = null;

export function confirmDelete(noteId) {
  deleteConfirmId = noteId;
  document.getElementById('delete-confirm-overlay').classList.add('open');
}

export function cancelDelete() {
  deleteConfirmId = null;
  document.getElementById('delete-confirm-overlay').classList.remove('open');
}

export function executeDelete() {
  if (deleteConfirmId !== null) deleteNote(deleteConfirmId);
  deleteConfirmId = null;
  document.getElementById('delete-confirm-overlay').classList.remove('open');
}

document.getElementById('delete-confirm-overlay').addEventListener('click', e => {
  if (e.target === document.getElementById('delete-confirm-overlay')) cancelDelete();
});

// ── Start-up welcome modal ────────────────────────────────────────────────────

export function closeStartModal() {
  document.getElementById('start-overlay').classList.remove('open');
}

export function openStartModal() {
  document.getElementById('start-overlay').classList.add('open');
}

(function showStartModal() {
  const intro = document.getElementById('start-intro');
  const msg   = document.getElementById('start-message');
  const hasContent = (intro && intro.textContent.trim()) || (msg && msg.textContent.trim());
  if (hasContent) {
    document.getElementById('start-overlay').classList.add('open');
  }
})();
