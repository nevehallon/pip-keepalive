<script setup lang="ts">
import { usePipReadyOverlay } from '../pipReadyOverlay'
import 'uno.css'

const overlay = usePipReadyOverlay()
</script>

<template>
  <div class="pointer-events-none fixed inset-0 z-2147483000">
    <button
      v-for="button in overlay.buttons.value"
      :key="button.id"
      type="button"
      class="pip-keepalive-btn"
      :class="{ 'pip-keepalive-btn-hidden': !button.revealed }"
      :style="{ transform: `translate(${button.left}px, ${button.top}px)` }"
      aria-label="Enter Picture-in-Picture"
      :aria-hidden="!button.revealed"
      :tabindex="button.revealed ? 0 : -1"
      :data-pip-keepalive-id="String(button.id)"
      @click="overlay.enterPip(button.video)"
    >
      ⧉
    </button>
  </div>
</template>

<style>
.pip-keepalive-btn {
  position: fixed;
  left: 0;
  top: 0;
  width: 48px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  border: 1px solid rgb(255 255 255 / 0.35);
  border-radius: 6px;
  background: rgb(13 148 136 / 0.92);
  color: #fff;
  font-size: 16px;
  line-height: 1;
  box-shadow: 0 2px 6px rgb(0 0 0 / 0.35);
  cursor: pointer;
  opacity: 0;
  visibility: hidden;
  transition: opacity 150ms ease;
}
.pip-keepalive-btn:not(.pip-keepalive-btn-hidden) {
  opacity: 1;
  visibility: visible;
}
.pip-keepalive-btn:hover {
  background: rgb(15 118 110);
}
.pip-keepalive-btn:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 1px;
}
</style>
