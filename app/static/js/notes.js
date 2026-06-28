// notes.js — note/marker CRUD, map markers, sidebar, info-window content, issue counts.

import { state } from './state.js';
import { escHtml, showError } from './util.js';
import { openEditModal, confirmDelete } from './ui.js';

export function loadNotes() {
  fetch('/notes').then(r => r.json()).then(notes => notes.forEach(addNote));
}

function potholeMarkerSize() {
  const zoom = state.map ? state.map.getZoom() : 13;
  return Math.max(10, Math.min(26, Math.round(8 * Math.pow(1.19, zoom - 10))));
}

export function potholeLabel() {
  return { text: '🕳️', fontSize: `${potholeMarkerSize()}px` };
}

export function updatePotholeMarkers() {
  const label = potholeLabel();
  Object.values(state.noteMarkers).forEach(entry => {
    if (entry.note?.type === 'pothole' && entry.marker) entry.marker.setLabel(label);
  });
}

// Inline SVG matching the map marker: white rectangle + two support poles.
export function bannerSvgHtml(size = 14) {
  const w = size, h = Math.round(size * 18 / 20);
  return `<svg width="${w}" height="${h}" viewBox="0 0 20 18" fill="none" xmlns="http://www.w3.org/2000/svg" style="vertical-align:middle;display:inline-block">` +
    `<rect x="0.75" y="0.75" width="18.5" height="9.5" fill="white" stroke="#999" stroke-width="1.5"/>` +
    `<line x1="3" y1="10" x2="3" y2="17.5" stroke="#999" stroke-width="1.5" stroke-linecap="round"/>` +
    `<line x1="17" y1="10" x2="17" y2="17.5" stroke="#999" stroke-width="1.5" stroke-linecap="round"/>` +
    `</svg>`;
}

function bannerIconScale() {
  const zoom = state.map ? state.map.getZoom() : 13;
  return Math.max(0.5, Math.min(2.0, 0.5 * Math.pow(1.19, zoom - 10)));
}

export function getBannerIcon() {
  return {
    path: 'M -10 -8 L 10 -8 L 10 2 L -10 2 Z M -7 2 L -7 10 M 7 2 L 7 10',
    fillColor: '#ffffff',
    fillOpacity: 1,
    strokeColor: '#999999',
    strokeWeight: 1.5,
    scale: bannerIconScale(),
    anchor: new google.maps.Point(0, 10),
  };
}

export function updateBannerMarkers() {
  const icon = getBannerIcon();
  Object.values(state.noteMarkers).forEach(entry => {
    if (entry.note?.type === 'unwanted_banner' && entry.marker) {
      entry.marker.setIcon(icon);
    }
  });
}

function getNoteIcon(note) {
  if (note.type === 'unwanted_banner') return getBannerIcon();
  if (note.type === 'pothole') {
    return { path: google.maps.SymbolPath.CIRCLE, fillOpacity: 0, strokeOpacity: 0, scale: 1 };
  }
  return { path: google.maps.SymbolPath.CIRCLE, fillColor: '#424242', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 1.5, scale: 5 };
}

function wireInfoWindow(iw, note) {
  iw.addListener('domready', () => {
    document.getElementById(`iw-edit-${note.id}`)
      ?.addEventListener('click', () => { iw.close(); state.openInfoWindow = null; openEditModal(note.id); });
    document.getElementById(`iw-delete-${note.id}`)
      ?.addEventListener('click', () => confirmDelete(note.id));
  });
}

export function addNote(note) {
  const iw = new google.maps.InfoWindow({ content: buildInfoContent(note) });
  wireInfoWindow(iw, note);
  iw.addListener('closeclick', () => { state.openInfoWindow = null; });

  if (note.type === 'bad_road' && note.path?.length) {
    const polylinePath = note.path.map(p => new google.maps.LatLng(p.lat, p.lng));
    const poly = new google.maps.Polyline({
      path: polylinePath,
      strokeColor: '#ff9800', strokeWeight: 7,
      strokeOpacity: note.status === 'resolved' ? 0.3 : 0.85, zIndex: 11, map: state.map,
    });
    const clickPos = new google.maps.LatLng(note.lat, note.lng);
    poly.addListener('click', () => {
      if (reportMenuOpen()) return;
      if (state.openInfoWindow) state.openInfoWindow.close();
      iw.setPosition(clickPos);
      iw.open(state.map);
      state.openInfoWindow = iw;
      highlightSidebarItem(note.id);
    });
    state.noteMarkers[note.id] = { marker: null, polyline: poly, iw, note };
    addSidebarItem(note);
    applyFixedVisibility(state.noteMarkers[note.id]);
    updateIssueCounts();
    return;
  }

  const markerOpts = {
    position: { lat: note.lat, lng: note.lng },
    map: state.map,
    title: note.area || note.road || note.text || 'Note',
    icon: getNoteIcon(note),
    opacity: note.status === 'resolved' ? 0.4 : 1,
  };
  if (note.type === 'pothole') markerOpts.label = potholeLabel();
  const marker = new google.maps.Marker(markerOpts);
  marker.addListener('click', () => {
    if (reportMenuOpen()) return;
    if (state.openInfoWindow) state.openInfoWindow.close();
    iw.open(state.map, marker);
    state.openInfoWindow = iw;
    highlightSidebarItem(note.id);
  });
  state.noteMarkers[note.id] = { marker, polyline: null, iw, note };
  addSidebarItem(note);
  applyFixedVisibility(state.noteMarkers[note.id]);
  updateIssueCounts();
}

// True while the double-click "report issue" menu is open.
function reportMenuOpen() {
  return getComputedStyle(document.getElementById('dblclick-menu')).display !== 'none';
}

export function updateNote(updated) {
  const entry = state.noteMarkers[updated.id];
  if (!entry) return;
  entry.note = updated;
  if (entry.marker) entry.marker.setTitle(updated.area || updated.road || updated.text || 'Note');
  entry.iw.setContent(buildInfoContent(updated));
  wireInfoWindow(entry.iw, updated);
  updateSidebarItem(updated);
  applyFixedVisual(entry);
  applyFixedVisibility(entry);
  refreshEmptyState();
  updateCount();
  updateIssueCounts();
}

// Dim resolved (fixed) issues on the map and tag their sidebar item.
function applyFixedVisual(entry) {
  const fixed = entry.note?.status === 'resolved';
  if (entry.marker)   entry.marker.setOpacity(fixed ? 0.4 : 1);
  if (entry.polyline) entry.polyline.setOptions({ strokeOpacity: fixed ? 0.3 : 0.85 });
  const el = document.querySelector(`.note-item[data-note-id="${entry.note.id}"]`);
  if (el) setFixedSidebar(el, entry.note);
}

// Apply visibility for a single entry:
//  - Recent Markings sidebar: fixed (resolved) issues are never listed.
//  - Map: fixed issues are shown unless the user toggled them off (`fixedHidden`).
function applyFixedVisibility(entry) {
  const resolved = entry.note?.status === 'resolved';
  const mapVisible = !(resolved && state.fixedHidden);
  if (entry.marker)   entry.marker.setMap(mapVisible ? state.map : null);
  if (entry.polyline) entry.polyline.setMap(mapVisible ? state.map : null);
  const el = document.querySelector(`.note-item[data-note-id="${entry.note?.id}"]`);
  if (el) el.style.display = resolved ? 'none' : '';
}

// Toggle visibility of all fixed (resolved) issues — wired to the button in the
// Fixed count card. Replaces the old static ✅ icon.
export function toggleFixedVisibility(event) {
  if (event) event.stopPropagation();   // don't trigger the breakdown expand
  state.fixedHidden = !state.fixedHidden;
  Object.values(state.noteMarkers).forEach(applyFixedVisibility);
  if (state.fixedHidden && state.openInfoWindow) { state.openInfoWindow.close(); state.openInfoWindow = null; }
  const btn = document.getElementById('fixed-toggle-btn');
  if (btn) {
    btn.classList.toggle('hidden-active', state.fixedHidden);
    btn.title = state.fixedHidden ? 'Show fixed issues' : 'Hide fixed issues';
  }
}

// Toggle the "fixed" class + "✓ Fixed" badge on a sidebar item.
function setFixedSidebar(el, note) {
  const fixed = note.status === 'resolved';
  el.classList.toggle('fixed', fixed);
  let badge = el.querySelector('.note-fixed-badge');
  if (fixed && !badge) {
    badge = document.createElement('span');
    badge.className = 'note-fixed-badge';
    badge.textContent = '✓ Fixed';
    el.querySelector('.note-body').appendChild(badge);
  } else if (!fixed && badge) {
    badge.remove();
  }
}

export function deleteNote(id) {
  fetch(`/notes/${id}`, { method: 'DELETE' }).then(r => {
    if (!r.ok) { showError('Could not delete note.'); return; }
    const entry = state.noteMarkers[id];
    if (entry) {
      if (state.openInfoWindow === entry.iw) state.openInfoWindow = null;
      entry.iw.close();
      if (entry.marker)   entry.marker.setMap(null);
      if (entry.polyline) entry.polyline.setMap(null);
    }
    delete state.noteMarkers[id];
    removeSidebarItem(id);
    updateIssueCounts();
  });
}

function buildInfoContent(note) {
  const title   = note.area ? `<strong style="font-size:12px;color:#b0d5ce">${escHtml(note.area)}${note.pincode ? ' · ' + escHtml(note.pincode) : ''}</strong><br>` : '';
  const road    = note.road ? `<div style="font-size:11px;color:rgba(142,195,185,0.7);margin-bottom:5px">${escHtml(note.road)}</div>` : '';
  const fixed   = note.status === 'resolved' ? `<div style="font-size:11px;color:#81c784;font-weight:600;margin-bottom:5px">✓ Fixed</div>` : '';
  const actions = `<div style="display:flex;gap:5px">
    <button id="iw-edit-${note.id}" style="font-size:11px;cursor:pointer;background:none;border:1px solid rgba(255,255,255,0.35);border-radius:5px;padding:3px 8px;font-family:sans-serif;color:#b0d5ce">Edit</button>
    <button id="iw-delete-${note.id}" style="font-size:11px;cursor:pointer;background:none;border:1px solid #ef5350;border-radius:5px;padding:3px 8px;font-family:sans-serif;color:#ef5350">Delete</button>
  </div>`;
  return `<div style="font-family:sans-serif;font-size:12px;width:100%;padding-left:3px;padding-right:18px;box-sizing:border-box">${title}${road}${fixed}${actions}</div>`;
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

function noteTitle(note) {
  if (note.area && note.pincode) return `${note.area} · ${note.pincode}`;
  if (note.area)    return note.area;
  if (note.pincode) return note.pincode;
  if (note.road)    return note.road;
  return 'Pinned Note';
}

// Show the "No notes yet" placeholder when nothing is listed (fixed issues
// don't count, since they are never shown in Recent Markings).
function refreshEmptyState() {
  const list = document.getElementById('notes-list');
  const hasListed = Object.values(state.noteMarkers).some(e => e.note?.status !== 'resolved');
  const empty = list.querySelector('.empty-state');
  if (hasListed) {
    empty?.remove();
  } else if (!empty) {
    const el = document.createElement('div');
    el.className = 'empty-state';
    el.innerHTML = 'No notes yet.<br>Double-click the map to pin one.';
    list.appendChild(el);
  }
}

function addSidebarItem(note) {
  const thumbIcon = note.type === 'bad_road' ? '🚧'
    : note.type === 'pothole'         ? '🕳️'
    : note.type === 'unwanted_banner' ? bannerSvgHtml(18) : '📝';
  const thumb = note.image_url
    ? `<img class="note-thumb" src="${note.image_url}" alt="">`
    : `<div class="note-thumb-placeholder">${thumbIcon}</div>`;

  const item = document.createElement('div');
  item.className = 'note-item';
  item.dataset.noteId = note.id;
  const roadLine = note.road ? `<div class="note-road">${escHtml(note.road)}</div>` : '';

  item.innerHTML = `
    ${thumb}
    <div class="note-body">
      <div class="note-title">${escHtml(noteTitle(note))}</div>
      ${roadLine}
    </div>
    <div class="note-actions">
      <button class="note-action-btn edit" title="Edit">✏️</button>
      <button class="note-action-btn delete" title="Delete">✕</button>
    </div>`;

  item.addEventListener('click', () => {
    const entry = state.noteMarkers[note.id];
    if (!entry) return;
    const pos = entry.marker
      ? entry.marker.getPosition()
      : new google.maps.LatLng(entry.note.lat, entry.note.lng);
    state.map.panTo(pos);
    state.map.setZoom(16);
    if (state.openInfoWindow) state.openInfoWindow.close();
    if (entry.marker) {
      entry.iw.open(state.map, entry.marker);
    } else {
      entry.iw.setPosition(pos);
      entry.iw.open(state.map);
    }
    state.openInfoWindow = entry.iw;
    highlightSidebarItem(note.id);
  });

  item.querySelector('.edit').addEventListener('click', e => {
    e.stopPropagation();
    openEditModal(note.id);
  });

  item.querySelector('.delete').addEventListener('click', e => {
    e.stopPropagation();
    confirmDelete(note.id);
  });

  setFixedSidebar(item, note);
  document.getElementById('notes-list').prepend(item);
  refreshEmptyState();
  updateCount();
}

function updateSidebarItem(note) {
  const el = document.querySelector(`.note-item[data-note-id="${note.id}"]`);
  if (!el) return;
  el.querySelector('.note-type-badge')?.remove();
  el.querySelector('.note-title').textContent = noteTitle(note);
  const roadEl = el.querySelector('.note-road');
  if (note.road) {
    if (roadEl) { roadEl.textContent = note.road; }
    else {
      const div = document.createElement('div');
      div.className = 'note-road';
      div.textContent = note.road;
      el.querySelector('.note-title').after(div);
    }
  } else if (roadEl) {
    roadEl.remove();
  }
  const preview = el.querySelector('.note-preview');
  if (preview) {
    if (note.text) {
      preview.textContent = note.text;
      preview.classList.remove('muted');
    } else {
      preview.textContent = 'No description';
      preview.classList.add('muted');
    }
  }
  if (note.image_url) {
    const existing = el.querySelector('.note-thumb, .note-thumb-placeholder');
    if (existing?.tagName === 'DIV') {
      existing.outerHTML = `<img class="note-thumb" src="${note.image_url}" alt="">`;
    } else if (existing) {
      existing.src = note.image_url;
    }
  }
}

function removeSidebarItem(id) {
  document.querySelector(`.note-item[data-note-id="${id}"]`)?.remove();
  updateCount();
  refreshEmptyState();
}

function highlightSidebarItem(id) {
  document.querySelectorAll('.note-item').forEach(el =>
    el.classList.toggle('active', el.dataset.noteId === id));
  document.querySelector(`.note-item[data-note-id="${id}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function updateCount() {
  // Fixed (resolved) issues are never listed in Recent Markings — don't count them.
  const listed = Object.values(state.noteMarkers).filter(e => e.note?.status !== 'resolved').length;
  document.getElementById('notes-count').textContent = listed;
}

function updateIssueCounts() {
  let badRoad = 0, pothole = 0, banner = 0;
  let fixed = 0, fixedBadRoad = 0, fixedPothole = 0, fixedBanner = 0;
  Object.values(state.noteMarkers).forEach(entry => {
    const n = entry.note;
    if (!n) return;
    if (n.status === 'resolved') {
      fixed++;
      if (n.type === 'bad_road')            fixedBadRoad++;
      else if (n.type === 'pothole')         fixedPothole++;
      else if (n.type === 'unwanted_banner') fixedBanner++;
      return;
    }
    if (n.type === 'bad_road')            badRoad++;
    else if (n.type === 'pothole')         pothole++;
    else if (n.type === 'unwanted_banner') banner++;
  });
  document.getElementById('count-open').textContent            = badRoad + pothole + banner;
  document.getElementById('count-bad-road').textContent        = badRoad;
  document.getElementById('count-pothole').textContent         = pothole;
  document.getElementById('count-unwanted-banner').textContent = banner;
  document.getElementById('count-fixed').textContent           = fixed;
  document.getElementById('count-fixed-bad-road').textContent        = fixedBadRoad;
  document.getElementById('count-fixed-pothole').textContent         = fixedPothole;
  document.getElementById('count-fixed-unwanted-banner').textContent = fixedBanner;
}

// Expand/collapse the per-type breakdown under the Fixed count.
export function toggleFixedBreakdown() {
  document.getElementById('fixed-breakdown').classList.toggle('open');
  document.getElementById('fixed-caret').classList.toggle('open');
}
