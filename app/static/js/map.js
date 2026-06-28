// map.js — Google Maps init, road detection, highlights, report modes, context menus.

import { state } from './state.js';
import { showError } from './util.js';
import {
  loadNotes, updatePotholeMarkers, updateBannerMarkers,
  potholeLabel, getBannerIcon, bannerSvgHtml,
} from './notes.js';
import { openModal, closeModal, submitNote, closeStartModal } from './ui.js';

// Issue-marking popup is only offered once the map is zoomed in to street level.
const MIN_REPORT_ZOOM = 17;

const MAP_STYLES = [
  { elementType: 'geometry',                                                          stylers: [{ color: '#1d2c4d' }] },
  { elementType: 'labels.text.fill',                                                  stylers: [{ color: '#8ec3b9' }] },
  { elementType: 'labels.text.stroke',                                                stylers: [{ color: '#1a3646' }] },
  { featureType: 'administrative.country',  elementType: 'geometry.stroke',           stylers: [{ color: '#4b6878' }] },
  { featureType: 'administrative.province', elementType: 'geometry.stroke',           stylers: [{ color: '#4b6878' }] },
  { featureType: 'administrative.land_parcel', elementType: 'labels.text.fill',       stylers: [{ color: '#64779e' }] },
  { featureType: 'landscape.natural',       elementType: 'geometry',                  stylers: [{ color: '#023e58' }] },
  { featureType: 'road',                    elementType: 'geometry',                  stylers: [{ color: '#304a7d' }] },
  { featureType: 'road',                    elementType: 'labels.text.fill',          stylers: [{ color: '#98a5be' }] },
  { featureType: 'road',                    elementType: 'labels.text.stroke',        stylers: [{ color: '#1d2c4d' }] },
  { featureType: 'road.highway',            elementType: 'geometry',                  stylers: [{ color: '#2c6675' }] },
  { featureType: 'road.highway',            elementType: 'geometry.stroke',           stylers: [{ color: '#255763' }] },
  { featureType: 'road.highway',            elementType: 'labels',                    stylers: [{ visibility: 'off' }] },
  { featureType: 'water',                   elementType: 'geometry',                  stylers: [{ color: '#0e1626' }] },
  { featureType: 'water',                   elementType: 'labels.text.fill',          stylers: [{ color: '#4e6d70' }] },
  { featureType: 'landscape.man_made',      stylers: [{ visibility: 'off' }] },
  { featureType: 'poi',                     stylers: [{ visibility: 'off' }] },
  { featureType: 'transit',                 stylers: [{ visibility: 'off' }] },
];

// ── Map init ──────────────────────────────────────────────────────────────────

export function initMap() {
  const BENGALURU_BOUNDS = { north: 13.70, south: 12.25, east: 78.35, west: 76.85 };

  state.map = new google.maps.Map(document.getElementById('map'), {
    center: { lat: 12.9716, lng: 77.5946 },
    zoom: 13,
    minZoom: 10,
    restriction: { latLngBounds: BENGALURU_BOUNDS, strictBounds: true },
    styles: MAP_STYLES,
    disableDoubleClickZoom: true,
    draggableCursor: 'crosshair',
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
  });

  state.geocoder          = new google.maps.Geocoder();
  state.directionsService = new google.maps.DirectionsService();

  let roadClickTimer = null;

  state.map.addListener('click', e => {
    clearTimeout(roadClickTimer);
    if (state.badRoadDraw.wasDrag) { state.badRoadDraw.wasDrag = false; return; }
    const latLng = e.latLng;
    if (state.reportMode === 'pothole') {
      roadClickTimer = setTimeout(() => reportPothole(latLng), 280);
    } else if (state.reportMode === 'bad-road') {
      roadClickTimer = setTimeout(() => reportBadRoad(latLng), 280);
    } else if (state.reportMode === 'banner') {
      roadClickTimer = setTimeout(() => reportBanner(latLng), 280);
    } else {
      roadClickTimer = setTimeout(() => {
        hideRoadMenu(); hideDblClickMenu(); hideMarkMenu(); clearFixedHighlight();
      }, 280);
    }
  });

  const DRAW_SNAP_D2 = 0.00014 * 0.00014;

  state.map.addListener('mousedown', e => {
    if (state.reportMode !== 'bad-road') return;
    state.badRoadDraw.active     = true;
    state.badRoadDraw.path       = [e.latLng];
    state.badRoadDraw.startValid = false;
    state.badRoadDraw.wasDrag    = false;
    state.map.setOptions({ draggable: false });

    state.geocoder.geocode({ location: e.latLng }, (results, status) => {
      if (!state.badRoadDraw.active) return;
      if (status === 'OK' && results[0]) {
        const snap = results[0].geometry.location;
        const d2   = (snap.lat() - e.latLng.lat()) ** 2 + (snap.lng() - e.latLng.lng()) ** 2;
        if (d2 <= DRAW_SNAP_D2 && results[0].address_components.find(c => c.types.includes('route'))) {
          state.badRoadDraw.startValid = true;
        }
      }
    });
  });

  state.map.addListener('mouseup', e => {
    if (!state.badRoadDraw.active) return;
    state.badRoadDraw.active = false;
    state.map.setOptions({ draggable: true });

    const path = state.badRoadDraw.path;
    const poly = state.badRoadDraw.polyline;
    state.badRoadDraw.polyline = null;

    const startPt = path[0], endPt = path[path.length - 1];
    const drawD2  = (endPt.lat() - startPt.lat()) ** 2 + (endPt.lng() - startPt.lng()) ** 2;
    if (drawD2 < 0.00018 * 0.00018) { if (poly) poly.setMap(null); return; }

    state.badRoadDraw.wasDrag = true;

    if (!state.badRoadDraw.startValid) {
      if (poly) poly.setMap(null);
      showError('Start drawing on a road.'); return;
    }

    state.geocoder.geocode({ location: endPt }, (results, status) => {
      if (status !== 'OK' || !results[0]) {
        if (poly) poly.setMap(null); showError('No road detected here. Draw along a road.'); return;
      }
      const snap = results[0].geometry.location;
      const d2   = (snap.lat() - endPt.lat()) ** 2 + (snap.lng() - endPt.lng()) ** 2;
      if (d2 > DRAW_SNAP_D2) {
        if (poly) poly.setMap(null); showError('No road detected here. Draw along a road.'); return;
      }
      const route = results[0].address_components.find(c => c.types.includes('route'));
      if (!route) {
        if (poly) poly.setMap(null); showError('No road detected here. Draw along a road.'); return;
      }
      clearFixedHighlight();
      state.fixedHighlight  = poly;
      state.pendingRoadPath = path.map(pt => ({ lat: pt.lat(), lng: pt.lng() }));
      openModal(path[Math.floor(path.length / 2)], {
        type: 'bad_road', modalTitle: '🚧 Report Bad Road', road: route.long_name,
      });
    });
  });

  state.map.addListener('dblclick', e => {
    clearTimeout(roadClickTimer);
    if (state.openInfoWindow) { showError('Close the open issue popup first.'); return; }
    hideRoadMenu();
    showDblClickMenu(e.latLng, e.domEvent.offsetX, e.domEvent.offsetY);
  });

  state.map.addListener('mousemove', e => {
    if (state.badRoadDraw.active) {
      state.badRoadDraw.path.push(e.latLng);
      if (!state.badRoadDraw.polyline) {
        state.badRoadDraw.polyline = new google.maps.Polyline({
          strokeColor: '#ff9800', strokeWeight: 5, strokeOpacity: 0.85, zIndex: 12, map: state.map,
        });
      }
      state.badRoadDraw.polyline.setPath(state.badRoadDraw.path);
      return;
    }

    const tooltip = document.getElementById('road-tooltip');
    const de = e.domEvent;
    tooltip.style.left = (de.offsetX + 14) + 'px';
    tooltip.style.top  = (de.offsetY - 38) + 'px';

    clearTimeout(state.hoverTimer);
    hideRoadTooltip();

    state.hoverTimer = setTimeout(() => {
      const latLng = e.latLng;
      state.geocoder.geocode({ location: latLng }, (results, status) => {
        if (status !== 'OK' || !results[0]) {
          clearHoverHighlight(); hideRoadTooltip(); state.hoveredRoadName = ''; state.hoveredLatLng = null; return;
        }
        const detected = roadNameAt(results, latLng);
        if (!detected) {
          clearHoverHighlight(); hideRoadTooltip(); state.hoveredRoadName = ''; state.hoveredLatLng = null; return;
        }
        state.hoveredRoadName = detected;
        state.hoveredLatLng   = latLng;
        tooltip.textContent = detected;
        if (document.getElementById('dblclick-menu').style.display === 'none') {
          tooltip.style.display = 'block';
        }

        const d = 0.002;
        state.directionsService.route({
          origin:      new google.maps.LatLng(latLng.lat() - d, latLng.lng()),
          destination: new google.maps.LatLng(latLng.lat() + d, latLng.lng()),
          waypoints:   [{ location: latLng, stopover: false }],
          travelMode:  google.maps.TravelMode.DRIVING,
        }, (res, st) => {
          if (st !== 'OK') return;
          const allSteps = res.routes[0].legs.flatMap(l => l.steps);
          let closestStep = null, minDist = Infinity;
          for (const step of allSteps) {
            for (const pt of step.path) {
              const d2 = (pt.lat() - latLng.lat()) ** 2 + (pt.lng() - latLng.lng()) ** 2;
              if (d2 < minDist) { minDist = d2; closestStep = step; }
            }
          }
          state.hoveredPath = closestStep?.path ?? res.routes[0].overview_path;
        });
      });
    }, 320);
  });

  state.map.addListener('mouseout', () => {
    clearTimeout(state.hoverTimer);
    setRoadCursor(false);
    clearHoverHighlight();
    state.hoveredPath     = null;
    state.hoveredRoadName = '';
    state.hoveredLatLng   = null;
    hideRoadTooltip();
  });

  document.getElementById('road-tooltip').addEventListener('dblclick', () => {
    if (!state.hoveredLatLng) return;
    if (state.openInfoWindow) { showError('Close the open issue popup first.'); return; }
    const tooltip = document.getElementById('road-tooltip');
    const x = parseInt(tooltip.style.left) - 14;
    const y = parseInt(tooltip.style.top) + 38;
    hideDblClickMenu();
    hideRoadMenu();
    showDblClickMenu(state.hoveredLatLng, x, y);
  });

  loadNotes();
  updateZoomIndicator();
  state.map.addListener('zoom_changed', () => {
    updatePotholeMarkers();
    updateBannerMarkers();
    updateZoomIndicator();
  });
}

// Reflect the current zoom level in the on-map indicator and flag when the user
// is too far out to mark issues (see MIN_REPORT_ZOOM / showDblClickMenu).
function updateZoomIndicator() {
  const el = document.getElementById('zoom-indicator');
  if (!el || !state.map) return;
  const zoom = state.map.getZoom();
  document.getElementById('zoom-level').textContent = zoom;
  const locked = zoom < MIN_REPORT_ZOOM;
  el.classList.toggle('locked', locked);   // below threshold → default white + hint
  el.classList.toggle('ready', !locked);   // at/above threshold → green
  el.title = locked ? 'Zoom in to mark issues' : 'You can mark issues at this zoom';
}

// ── Road detection ────────────────────────────────────────────────────────────

function setRoadCursor(_onRoad) {}

function roadNameAt(results, latLng) {
  const ROAD_D2   = 0.00027 * 0.00027;
  const roadResult = results.find(r => r.types.includes('route'));
  if (!roadResult) return null;
  const snap = roadResult.geometry.location;
  const d2   = (snap.lat() - latLng.lat()) ** 2 + (snap.lng() - latLng.lng()) ** 2;
  if (d2 > ROAD_D2) return null;
  const route = roadResult.address_components.find(c => c.types.includes('route'));
  return route ? route.long_name : null;
}

// ── Road path fetchers ────────────────────────────────────────────────────────

function fetchRoadPath(latLng, callback) {
  if (state.hoveredPath) { callback(state.hoveredPath); return; }
  const d = 0.002;
  state.directionsService.route({
    origin:      new google.maps.LatLng(latLng.lat() - d, latLng.lng()),
    destination: new google.maps.LatLng(latLng.lat() + d, latLng.lng()),
    waypoints:   [{ location: latLng, stopover: false }],
    travelMode:  google.maps.TravelMode.DRIVING,
  }, (result, status) => {
    if (status !== 'OK') { callback(null); return; }
    const allSteps = result.routes[0].legs.flatMap(l => l.steps);
    let closestStep = null, minDist = Infinity;
    for (const step of allSteps) {
      for (const pt of step.path) {
        const d2 = (pt.lat() - latLng.lat()) ** 2 + (pt.lng() - latLng.lng()) ** 2;
        if (d2 < minDist) { minDist = d2; closestStep = step; }
      }
    }
    callback(closestStep?.path ?? result.routes[0].overview_path);
  });
}

function fetchRoadPathAccurate(latLng, callback) {
  const d = 0.0015;

  function closestStepResult(res) {
    const allSteps = res.routes[0].legs.flatMap(l => l.steps);
    let best = null, minD = Infinity;
    for (const step of allSteps) {
      for (const pt of step.path) {
        const dist = (pt.lat() - latLng.lat()) ** 2 + (pt.lng() - latLng.lng()) ** 2;
        if (dist < minD) { minD = dist; best = step; }
      }
    }
    return { path: best?.path ?? res.routes[0].overview_path, minD };
  }

  let ns = null, ew = null, pending = 2;
  function pick() {
    if (--pending > 0) return;
    if (!ns && !ew) { callback(null); return; }
    if (!ns) { callback(ew.path); return; }
    if (!ew) { callback(ns.path); return; }
    callback(ns.minD <= ew.minD ? ns.path : ew.path);
  }

  state.directionsService.route({
    origin:      new google.maps.LatLng(latLng.lat() - d, latLng.lng()),
    destination: new google.maps.LatLng(latLng.lat() + d, latLng.lng()),
    waypoints:   [{ location: latLng, stopover: false }],
    travelMode:  google.maps.TravelMode.DRIVING,
  }, (res, st) => { if (st === 'OK') ns = closestStepResult(res); pick(); });

  state.directionsService.route({
    origin:      new google.maps.LatLng(latLng.lat(), latLng.lng() - d),
    destination: new google.maps.LatLng(latLng.lat(), latLng.lng() + d),
    waypoints:   [{ location: latLng, stopover: false }],
    travelMode:  google.maps.TravelMode.DRIVING,
  }, (res, st) => { if (st === 'OK') ew = closestStepResult(res); pick(); });
}

// ── Road highlights ───────────────────────────────────────────────────────────

function clearHoverHighlight() {
  if (state.hoverHighlight) { state.hoverHighlight.setMap(null); state.hoverHighlight = null; }
}

export function clearFixedHighlight() {
  if (state.fixedHighlight) { state.fixedHighlight.setMap(null); state.fixedHighlight = null; }
}

function clearPreviewHighlight() {
  if (state.previewHighlight) { state.previewHighlight.setMap(null); state.previewHighlight = null; }
}

function hideRoadTooltip() {
  document.getElementById('road-tooltip').style.display = 'none';
}

function fixRoad(latLng, menuX, menuY) {
  hideRoadMenu();
  state.roadMenuLatLng = latLng;
  clearFixedHighlight();
  fetchRoadPath(latLng, path => {
    if (!path) return;
    state.fixedHighlight = new google.maps.Polyline({
      path, strokeColor: '#2196f3', strokeWeight: 7, strokeOpacity: 0.9, zIndex: 11, map: state.map,
    });
    showRoadMenu(menuX, menuY, state.hoveredRoadName);
  });
}

// ── Report modes ──────────────────────────────────────────────────────────────

function roadSlice(latLng, path) {
  let minD = Infinity, ci = 0;
  for (let i = 0; i < path.length; i++) {
    const d = (path[i].lat() - latLng.lat()) ** 2 + (path[i].lng() - latLng.lng()) ** 2;
    if (d < minD) { minD = d; ci = i; }
  }
  const R2 = 0.00135 * 0.00135;
  let s = ci, e = ci;
  for (let i = ci - 1; i >= 0; i--) {
    const d = (path[i].lat() - latLng.lat()) ** 2 + (path[i].lng() - latLng.lng()) ** 2;
    if (d <= R2) s = i; else break;
  }
  for (let i = ci + 1; i < path.length; i++) {
    const d = (path[i].lat() - latLng.lat()) ** 2 + (path[i].lng() - latLng.lng()) ** 2;
    if (d <= R2) e = i; else break;
  }
  const slice = path.slice(s, e + 1);
  return slice.length >= 2 ? slice : path;
}

function reportBadRoad(latLng, roadName) {
  if (roadName) { _doReportBadRoad(latLng, roadName); return; }
  state.geocoder.geocode({ location: latLng }, (results, status) => {
    if (status !== 'OK' || !results[0]) { showError('No road detected here. Click on a road.'); return; }
    const detected = roadNameAt(results, latLng);
    if (!detected) { showError('No road detected here. Click on a road.'); return; }
    _doReportBadRoad(latLng, detected);
  });
}

function _doReportBadRoad(latLng, roadName) {
  clearFixedHighlight();
  const doOpen = path => {
    if (path && path.length >= 2) {
      const slice = roadSlice(latLng, path);
      state.pendingRoadPath = slice.map(pt => ({ lat: pt.lat(), lng: pt.lng() }));
      state.fixedHighlight = new google.maps.Polyline({
        path: slice, strokeColor: '#ff9800', strokeWeight: 7, strokeOpacity: 0.9, zIndex: 11, map: state.map,
      });
    }
    openModal(latLng, { type: 'bad_road', modalTitle: '🚧 Report Bad Road', road: roadName });
  };
  const cached = state.dblClickPath || state.hoveredPath;
  if (cached) { doOpen(cached); return; }
  fetchRoadPathAccurate(latLng, path => doOpen(path));
}

function reportPothole(latLng, roadName) {
  state.geocoder.geocode({ location: latLng }, (results, status) => {
    if (status !== 'OK' || !results[0]) { showError('No road detected here. Click on a road.'); return; }
    const detected = roadNameAt(results, latLng);
    if (!detected) { showError('No road detected here. Click on a road.'); return; }
    openModal(latLng, { type: 'pothole', modalTitle: '🕳️ Report Pothole', road: roadName || detected });
  });
}

// Banners aren't tied to a road, so place one wherever the user clicks.
function reportBanner(latLng) {
  openModal(latLng, { type: 'unwanted_banner', modalTitleHtml: `${bannerSvgHtml(15)} Report Unwanted Banner` });
}

function setReportMode(mode) {
  if (state.badRoadDraw.active) {
    state.badRoadDraw.active = false;
    state.map.setOptions({ draggable: true });
    if (state.badRoadDraw.polyline) { state.badRoadDraw.polyline.setMap(null); state.badRoadDraw.polyline = null; }
    state.badRoadDraw.path = [];
  }
  state.reportMode = mode;
  document.getElementById('mark-issue-btn')?.classList.toggle('active', !!mode);
  const status  = document.getElementById('report-status');
  const statusT = document.getElementById('report-status-text');
  if (mode && status && statusT) {
    const hints = {
      'bad-road': 'Click or drag along a road to mark it.',
      'pothole':  'Click on a road to pin a pothole.',
      'banner':   'Click where the unwanted banner is.',
    };
    statusT.textContent = hints[mode] || '';
    status.classList.add('open');
    state.map.setOptions({ draggableCursor: 'crosshair' });
    clearFixedHighlight();
    hideRoadMenu();
    hideMarkMenu();
  } else if (status) {
    status.classList.remove('open');
    state.map.setOptions({ draggableCursor: '' });
  }
}

// ── Manual "Mark an issue" menu ───────────────────────────────────────────────

function showMarkMenu() {
  hideRoadMenu();
  hideDblClickMenu();
  document.getElementById('mark-issue-menu').classList.add('open');
}

function hideMarkMenu() {
  document.getElementById('mark-issue-menu').classList.remove('open');
}

function toggleMarkMenu() {
  if (document.getElementById('mark-issue-menu').classList.contains('open')) hideMarkMenu();
  else showMarkMenu();
}

// ── Context menus ─────────────────────────────────────────────────────────────

function showDblClickMenu(latLng, x, y) {
  if (state.map.getZoom() < MIN_REPORT_ZOOM) {
    showError('Zoom in closer to mark an issue.');
    return;
  }
  document.getElementById('dblclick-menu').style.display = 'none';
  clearPreviewHighlight();
  clearTimeout(state.hoverTimer);
  hideRoadTooltip();

  const token = ++state.dblClickMenuToken;
  state.dblClickMenuLatLng = latLng;
  state.dblClickRoadName   = '';
  state.dblClickPath       = null;
  state.previewPath        = null;

  state.geocoder.geocode({ location: latLng }, (results, status) => {
    if (token !== state.dblClickMenuToken) return;
    if (status !== 'OK' || !results[0]) return;

    const detected = roadNameAt(results, latLng);
    if (!detected) return;

    state.dblClickRoadName = detected;

    const badRoadBtn = document.getElementById('dblclick-bad-road');
    const potholeBtn = document.getElementById('dblclick-pothole');
    const bannerBtn  = document.getElementById('dblclick-unwanted-banner');
    badRoadBtn.disabled = false;
    potholeBtn.disabled = false;
    bannerBtn.disabled  = false;

    const menu = document.getElementById('dblclick-menu');
    const tile = document.getElementById('map-tile');
    const menuW = 160, menuH = 100;
    menu.style.left    = Math.min(x + 28, tile.offsetWidth - menuW - 8) + 'px';
    menu.style.top     = Math.max(y - menuH - 28, 8) + 'px';
    menu.style.display = 'block';

    badRoadBtn.onmouseenter = () => {
      clearPreviewHighlight();
      if (state.dblClickPath) {
        state.previewHighlight = new google.maps.Polyline({
          path: roadSlice(latLng, state.dblClickPath),
          strokeColor: '#ff9800', strokeWeight: 6, strokeOpacity: 0.75, zIndex: 10, map: state.map,
        });
      }
    };
    badRoadBtn.onmouseleave = clearPreviewHighlight;

    potholeBtn.onmouseenter = () => {
      clearPreviewHighlight();
      state.previewHighlight = new google.maps.Marker({
        position: latLng, map: state.map,
        icon:  { path: google.maps.SymbolPath.CIRCLE, fillOpacity: 0, strokeOpacity: 0, scale: 1 },
        label: potholeLabel(),
      });
    };
    potholeBtn.onmouseleave = clearPreviewHighlight;

    bannerBtn.onmouseenter = () => {
      clearPreviewHighlight();
      state.previewHighlight = new google.maps.Marker({
        position: latLng, map: state.map,
        icon: getBannerIcon(),
      });
    };
    bannerBtn.onmouseleave = clearPreviewHighlight;
  });

  fetchRoadPathAccurate(latLng, path => {
    if (token !== state.dblClickMenuToken) return;
    state.dblClickPath = path;
  });
}

function hideDblClickMenu() {
  clearPreviewHighlight();
  state.previewPath = null;
  const badRoadBtn = document.getElementById('dblclick-bad-road');
  const potholeBtn = document.getElementById('dblclick-pothole');
  const bannerBtn  = document.getElementById('dblclick-unwanted-banner');
  badRoadBtn.onmouseenter = badRoadBtn.onmouseleave = null;
  potholeBtn.onmouseenter = potholeBtn.onmouseleave = null;
  bannerBtn.onmouseenter  = bannerBtn.onmouseleave  = null;
  document.getElementById('dblclick-menu').style.display = 'none';
  state.dblClickMenuLatLng = null;
  state.dblClickRoadName   = '';
  state.dblClickPath       = null;
}

function showRoadMenu(x, y, roadName) {
  const menu  = document.getElementById('road-menu');
  const nameEl = document.getElementById('road-menu-name');
  if (roadName) { nameEl.textContent = roadName; nameEl.style.display = 'block'; }
  else          { nameEl.style.display = 'none'; }
  const tile = document.getElementById('map-tile');
  const menuW = 180, menuH = 90;
  menu.style.left    = Math.min(x + 8, tile.offsetWidth - menuW - 8) + 'px';
  menu.style.top     = Math.max(y - menuH - 8, 8) + 'px';
  menu.style.display = 'block';
}

function hideRoadMenu() {
  document.getElementById('road-menu').style.display = 'none';
}

// ── Event listeners ───────────────────────────────────────────────────────────

document.getElementById('road-menu-add-note').addEventListener('click', () => {
  const roadName = document.getElementById('road-menu-name').textContent;
  hideRoadMenu();
  if (state.roadMenuLatLng) openModal(state.roadMenuLatLng, { road: roadName });
});

document.getElementById('road-menu-clear').addEventListener('click', () => {
  hideRoadMenu();
  clearFixedHighlight();
});

document.getElementById('dblclick-bad-road').addEventListener('click', () => {
  const latLng = state.dblClickMenuLatLng;
  const road   = state.dblClickRoadName;
  hideDblClickMenu();
  if (latLng) reportBadRoad(latLng, road);
});

document.getElementById('dblclick-pothole').addEventListener('click', () => {
  const latLng = state.dblClickMenuLatLng;
  const road   = state.dblClickRoadName;
  hideDblClickMenu();
  if (latLng) reportPothole(latLng, road);
});

document.getElementById('dblclick-unwanted-banner').addEventListener('click', () => {
  const latLng = state.dblClickMenuLatLng;
  const road   = state.dblClickRoadName;
  hideDblClickMenu();
  if (latLng) openModal(latLng, { type: 'unwanted_banner', modalTitleHtml: `${bannerSvgHtml(15)} Report Unwanted Banner`, road });
});

// Manual "Mark an issue" button → type menu → report mode.
document.getElementById('mark-issue-btn').addEventListener('click', () => {
  if (state.reportMode) { setReportMode(null); return; }   // already marking → exit
  toggleMarkMenu();
});

document.getElementById('mark-bad-road').addEventListener('click', () => {
  hideMarkMenu();
  setReportMode('bad-road');
});

document.getElementById('mark-pothole').addEventListener('click', () => {
  hideMarkMenu();
  setReportMode('pothole');
});

document.getElementById('mark-unwanted-banner').addEventListener('click', () => {
  hideMarkMenu();
  setReportMode('banner');
});

document.getElementById('report-cancel').addEventListener('click', () => setReportMode(null));

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && document.getElementById('start-overlay').classList.contains('open')) {
    e.preventDefault();
    closeStartModal();
    return;
  }
  if (e.key === 'Escape') {
    closeModal(); hideRoadMenu(); hideDblClickMenu(); clearFixedHighlight(); setReportMode(null);
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submitNote();
});
