<script setup lang="ts">
import { usePipPickerSingleton } from '../pipPicker'
import 'uno.css'

// Reuse the module-load singleton so the relay servant and page listeners are
// registered the instant the MAIN content script boots (not gated on this Vue
// component mounting), and so there is exactly one instance — no duplicate
// document listeners, no serve(kind) collision.
const picker = usePipPickerSingleton()
</script>

<template>
  <div
    v-if="picker.visible.value"
    class="pip-picker"
    :style="{ left: `${picker.x.value}px`, top: `${picker.y.value}px` }"
    role="menu"
    aria-label="Picture-in-Picture media"
  >
    <div class="pip-picker-head">
      Media on this page
    </div>
    <ul v-if="picker.picks.value.length" class="pip-picker-list">
      <li
        v-for="pick in picker.picks.value"
        :key="pick.id"
        class="pip-picker-item"
        role="menuitem"
        :data-pip-media-kind="pick.kind"
        @click="picker.pick(pick.id)"
      >
        <span class="pip-picker-kind">{{ pick.kind }}</span>
        <span class="pip-picker-label">{{ pick.label }}</span>
        <span class="pip-picker-arrow">⧉</span>
      </li>
    </ul>
    <div v-else class="pip-picker-empty">
      No media elements found on this page
    </div>
  </div>
</template>

<style>
.pip-picker {
  position: fixed;
  z-index: 2147483001;
  min-width: 220px;
  max-width: 320px;
  background: rgb(20 22 26 / 0.96);
  border: 1px solid rgb(255 255 255 / 0.14);
  border-radius: 8px;
  color: #f4f4f5;
  font-size: 12px;
  font-family: system-ui, sans-serif;
  line-height: 1.4;
  box-shadow: 0 8px 28px rgb(0 0 0 / 0.45);
  pointer-events: auto;
  user-select: none;
  overflow: hidden;
}
.pip-picker-head {
  padding: 8px 10px;
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: rgb(255 255 255 / 0.55);
  border-bottom: 1px solid rgb(255 255 255 / 0.08);
}
.pip-picker-list {
  list-style: none;
  margin: 0;
  padding: 4px;
  max-height: 280px;
  overflow-y: auto;
}
.pip-picker-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
}
.pip-picker-item:hover,
.pip-picker-item:focus-visible {
  background: rgb(13 148 136 / 0.9);
  outline: none;
}
.pip-picker-kind {
  flex: 0 0 auto;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgb(255 255 255 / 0.12);
}
.pip-picker-label {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pip-picker-arrow {
  flex: 0 0 auto;
  opacity: 0.55;
}
.pip-picker-empty {
  padding: 10px;
  color: rgb(255 255 255 / 0.45);
}
</style>
