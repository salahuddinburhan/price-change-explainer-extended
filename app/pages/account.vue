<template>
  <div class="grid gap-6 md:grid-cols-2">
    <UCard>
      <template #header>
        <h1 class="text-xl font-semibold">My account</h1>
      </template>
      <UAlert v-if="mustChange" color="warning" variant="subtle" class="mb-4" title="Choose your own password" description="You signed in with a temporary password. Choose a new one (at least 12 characters) to continue." />
      <form novalidate class="space-y-4" @submit.prevent="change">
        <UFormField label="Current password" name="currentPassword" required>
          <UInput v-model="pw.currentPassword" type="password" autocomplete="current-password" class="w-full" />
        </UFormField>
        <UFormField label="New password" name="newPassword" help="At least 12 characters. A short sentence is easy to remember." :error="pwError" required>
          <UInput v-model="pw.newPassword" type="password" autocomplete="new-password" class="w-full" />
        </UFormField>
        <UAlert v-if="msg" :color="msgOk ? 'success' : 'error'" variant="subtle" :title="msg" role="status" />
        <UButton type="submit" :loading="saving">Change password</UButton>
      </form>
    </UCard>
    <UCard>
      <template #header>
        <h2 class="text-lg font-semibold">Notifications</h2>
        <p class="text-sm text-(--ui-text-muted)">Email is simulated: what would be emailed to you is listed here.</p>
      </template>
      <p v-if="pending">Loading...</p>
      <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
      <p v-else-if="!notes?.length" class="text-sm">No notifications yet.</p>
      <ul v-else class="space-y-3">
        <li v-for="n in notes" :key="n.id" class="border-b border-(--ui-border) pb-2">
          <p class="font-medium text-sm">{{ n.subject }}</p>
          <p class="text-sm">{{ n.body }}</p>
          <p class="text-xs text-(--ui-text-muted)">{{ dateTime(n.at) }}</p>
        </li>
      </ul>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { passwordSchema } from '~~/shared/utils/schemas'

useHead({ title: 'My account' })
const { user, fetch: refreshSession } = useUserSession()
const mustChange = computed(() => !!(user.value as { mustChangePassword?: boolean } | null)?.mustChangePassword)
const { data: notes, pending, error } = await useFetch<{ id: number, at: string, subject: string, body: string }[]>('/api/notifications', { lazy: true, server: !mustChange.value })
const pw = reactive({ currentPassword: '', newPassword: '' })
const pwError = ref<string>()
const msg = ref('')
const msgOk = ref(false)
const saving = ref(false)
async function change() {
  msg.value = ''
  const r = passwordSchema.safeParse(pw.newPassword)
  pwError.value = r.success ? undefined : r.error.issues[0]?.message
  if (!r.success || !pw.currentPassword) { if (!pw.currentPassword) msg.value = 'Enter your current password.'; return }
  saving.value = true
  try {
    await $fetch('/api/auth/password', { method: 'POST', body: pw })
    msgOk.value = true
    msg.value = 'Your password was changed.'
    pw.currentPassword = pw.newPassword = ''
    const was = mustChange.value
    await refreshSession()
    if (was) await navigateTo('/')
  }
  catch (e) { msgOk.value = false; msg.value = errorText(e) }
  finally { saving.value = false }
}
</script>
