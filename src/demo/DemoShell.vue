<script setup>
// The /demo route's layout: the demo banner above the app's own shell. The
// shell's RouterView renders the demo routes' children (src/demo/router.js).
import AppShell from '@/layouts/AppShell.vue'
import DemoBanner from './DemoBanner.vue'
</script>

<template>
  <DemoBanner />
  <AppShell />
</template>
