// main.js — entry point. Importing the modules runs their event-wiring side effects;
// this module then exposes the functions the inline HTML handlers call on `window`
// and hands `initMap` to the Google Maps callback.

import { initMap } from './map.js';
import { toggleFixedVisibility, toggleFixedBreakdown } from './notes.js';
import {
  openStartModal, closeStartModal, closeModal, submitNote, markIssueFixed,
  previewImage, handleDrop, removeImage, cancelDelete, executeDelete,
} from './ui.js';

// index.html still uses inline onclick/onchange/ondrop attributes; expose the
// functions they reference. (Internal state and helpers stay module-scoped.)
Object.assign(window, {
  initMap,
  toggleFixedVisibility, toggleFixedBreakdown,
  openStartModal, closeStartModal, closeModal, submitNote, markIssueFixed,
  previewImage, handleDrop, removeImage, cancelDelete, executeDelete,
});

// Google Maps is loaded with `callback=initMap`. Module scripts are deferred, so we
// normally define window.initMap before Maps finishes loading. If Maps wins the race
// its callback no-ops, so run initMap ourselves once the library is present.
if (window.google && window.google.maps && window.google.maps.Map) {
  initMap();
}
