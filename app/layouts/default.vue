<template>
  <div class="min-h-screen bg-(--ui-bg) text-(--ui-text)">
    <a href="#main" class="skip-link">Skip to content</a>
    <header class="border-b border-(--ui-border) bg-(--ui-bg-elevated)">
      <div class="mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <NuxtLink to="/" class="font-semibold text-base">Price Change Explainer</NuxtLink>
        <nav v-if="loggedIn" aria-label="Main" class="flex flex-wrap gap-1">
          <NuxtLink v-for="l in links" :key="l.to" :to="l.to" class="px-3 py-2 rounded-md text-sm hover:bg-(--ui-bg-accented)" active-class="bg-(--ui-bg-accented) font-semibold" :aria-current="route.path === l.to ? 'page' : undefined">
            {{ l.label }}
          </NuxtLink>
        </nav>
        <div v-if="loggedIn" class="ml-auto flex items-center gap-3 text-sm">
          <NuxtLink to="/account" class="hover:underline">{{ u?.name }} <span class="text-(--ui-text-muted)">({{ ROLE_LABEL[u?.role ?? ''] }})</span></NuxtLink>
          <UButton size="sm" color="neutral" variant="outline" :loading="signingOut" @click="signOut">Sign out</UButton>
        </div>
      </div>
    </header>
    <main id="main" class="mx-auto max-w-7xl px-4 py-6" tabindex="-1">
      <slot />
    </main>
    <footer class="mx-auto max-w-7xl px-4 py-6 text-xs text-(--ui-text-muted)">
      Prices are exact decimals with their currency. Effective dates are Malaysia time (Asia/Kuala_Lumpur). Email is simulated: notifications are on your account page.
    </footer>
  </div>
</template>

<script setup lang="ts">
const route = useRoute()
const { loggedIn, user, clear } = useUserSession()
const u = computed(() => user.value as { name: string, role: string } | null)
const signingOut = ref(false)
const LINKS: Record<string, { to: string, label: string }[]> = {
  supplier: [{ to: '/supplier/submit', label: 'Submit a price' }, { to: '/supplier/history', label: 'My submissions' }],
  item_manager: [{ to: '/manager/queue', label: 'Approval queue' }, { to: '/manager/export', label: 'Export for SAP' }],
  procurement: [{ to: '/procurement', label: 'Why did the price change?' }],
  admin: [{ to: '/admin/users', label: 'Accounts' }, { to: '/admin/import', label: 'Import & data' }, { to: '/admin/audit', label: 'Audit log' }, { to: '/admin/outbox', label: 'Outbox & AI use' }],
}
const links = computed(() => LINKS[u.value?.role ?? ''] ?? [])
async function signOut() {
  signingOut.value = true
  try { await $fetch('/api/auth/logout', { method: 'POST' }) }
  catch { /* session may already be gone */ }
  await clear()
  signingOut.value = false
  await navigateTo('/login')
}
</script>
