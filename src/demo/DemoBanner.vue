<script setup>
// Shown on every /demo page (src/demo/DemoShell.vue). Both actions are real
// page loads, which is what switches demo mode off.
import { DEMO_BANNER_TEXT, leaveDemo } from '@/lib/demo-mode.js'
</script>

<template>
  <section class="demo-banner" role="region" aria-label="Demo" data-test="demo-banner">
    <p class="text">
      <span class="tag" aria-hidden="true">Demo</span>
      {{ DEMO_BANNER_TEXT }}
    </p>
    <div class="actions">
      <a
        href="/login"
        class="btn btn-primary"
        data-test="demo-signin"
        @click.prevent="leaveDemo('/login')"
        >Sign in</a
      >
      <a
        href="/welcome"
        class="btn btn-secondary"
        data-test="demo-exit"
        @click.prevent="leaveDemo('/welcome')"
        >Exit demo</a
      >
    </div>
  </section>
</template>

<style scoped>
.demo-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  margin: 0.5rem 0;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border-hover);
  border-radius: 12px;
  background: var(--color-background-soft);
  color: var(--color-heading);
}

.text {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  font-weight: 600;
}

.tag {
  padding: 0.1rem 0.5rem;
  border-radius: 999px;
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-size: 0.8rem;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.actions {
  display: flex;
  gap: 0.5rem;
}

.actions .btn {
  min-height: 44px;
  padding: 0.4rem 1rem;
}
</style>
