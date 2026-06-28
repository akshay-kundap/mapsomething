// state.js — shared mutable runtime state, centralised in one object so modules
// can read and write it without polluting the global namespace. Import `state`
// wherever you need it; assign to its properties to update (e.g. state.map = ...).

export const state = {
  // Google Maps services (set once in initMap)
  map: null,
  geocoder: null,
  directionsService: null,

  // Road hover detection
  hoverTimer: null,
  hoverHighlight: null,
  fixedHighlight: null,
  hoveredPath: null,
  hoveredRoadName: '',
  hoveredLatLng: null,

  // Road context menu / report flow
  roadMenuLatLng: null,
  pendingNoteType: null,
  pendingRoadPath: null,

  // Double-click report menu
  dblClickMenuLatLng: null,
  previewHighlight: null,
  previewPath: null,
  dblClickRoadName: '',
  dblClickPath: null,
  dblClickMenuToken: 0,

  // Bad-road free-draw (object properties are mutated in place)
  badRoadDraw: { active: false, path: [], polyline: null, startValid: false, wasDrag: false },

  // Notes / markers
  noteMarkers: {},
  pendingLatLng: null,
  editingNoteId: null,
  openInfoWindow: null,
  reportMode: null,
  fixedHidden: false,   // when true, resolved (fixed) issues are hidden from the map
};
