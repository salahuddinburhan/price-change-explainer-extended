<template>
  <div class="mx-auto max-w-md">
    <UCard>
      <template #header>
        <h1 class="text-xl font-semibold">Sign in</h1>
        <p class="text-sm text-(--ui-text-muted)">Suppliers, item managers, procurement and administrators sign in here.</p>
      </template>
      <form novalidate class="space-y-4" @submit.prevent="submit">
        <UFormField label="Work email" name="email" :error="fieldErr.email" required>
          <UInput v-model="form.email" type="email" autocomplete="username" class="w-full" />
        </UFormField>
        <UFormField label="Password" name="password" :error="fieldErr.password" required>
          <UInput v-model="form.password" type="password" autocomplete="current-password" class="w-full" />
        </UFormField>
        <UAlert v-if="error" color="error" variant="subtle" :title="error" role="alert" />
        <UButton type="submit" block :loading="loading">Sign in</UButton>
      </form>
      <template #footer>
        <p class="text-xs text-(--ui-text-muted)">Forgot your password? Ask the administrator to reset it. After 5 wrong passwords the account is locked for 15 minutes.</p>
        <p class="text-xs text-(--ui-text-muted) mt-2">Privacy: this system keeps your name, work email, the prices and reasons you submit, and a log of
          what you do here (kept 7 years), only to process supplier prices. You can see your own submissions under History; ask the
          administrator to correct your details.</p>
      </template>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { loginSchema } from '~~/shared/utils/schemas'

useHead({ title: 'Sign in' })
const route = useRoute()
const { fetch: refreshSession } = useUserSession()
const form = reactive({ email: '', password: '' })
const fieldErr = reactive<Record<string, string | undefined>>({})
const error = ref('')
const loading = ref(false)

async function submit() {
  error.value = ''
  fieldErr.email = fieldErr.password = undefined
  const r = loginSchema.safeParse(form)
  if (!r.success) {
    for (const i of r.error.issues) fieldErr[String(i.path[0])] = i.message
    return
  }
  loading.value = true
  try {
    const res = await $fetch<{ user: { role: string, mustChangePassword: boolean } }>('/api/auth/login', { method: 'POST', body: r.data })
    await refreshSession()
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') && !route.query.next.startsWith('//') ? route.query.next : null
    await navigateTo(res.user.mustChangePassword ? '/account' : next ?? ROLE_HOME[res.user.role] ?? '/')
  }
  catch (e) { error.value = errorText(e, 'Sign-in failed.') }
  finally { loading.value = false; form.password = '' }
}
</script>
