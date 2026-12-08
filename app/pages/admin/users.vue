<template>
  <div>
    <h1 class="text-2xl font-semibold mb-4">Accounts</h1>
    <div class="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <UCard>
        <template #header><h2 class="font-semibold">Create an account</h2></template>
        <form novalidate class="space-y-4" @submit.prevent="create">
          <UFormField label="Name" name="name" :error="err.name" required><UInput v-model="form.name" class="w-full" autocomplete="off" /></UFormField>
          <UFormField label="Work email" name="email" :error="err.email" required><UInput v-model="form.email" type="email" class="w-full" autocomplete="off" /></UFormField>
          <UFormField label="Role" name="role" required>
            <USelect v-model="form.role" :items="roleOptions" class="w-full" />
          </UFormField>
          <UFormField v-if="form.role === 'supplier'" label="SAP vendor" name="vendorId" :error="err.vendorId" help="The supplier sees and submits only this vendor's items." required>
            <USelect v-model="form.vendorId" :items="vendorOptions" placeholder="Choose a vendor" class="w-full" />
          </UFormField>
          <UAlert v-if="msg" :color="msgOk ? 'success' : 'error'" variant="subtle" :title="msg" role="status" />
          <UButton type="submit" :loading="saving">Create account</UButton>
        </form>
        <p class="text-xs mt-3 text-(--ui-text-muted)">Only a name and a work email are stored for each person (PDPA: no other contact details).</p>
      </UCard>

      <div>
        <UAlert v-if="temp" color="info" variant="subtle" class="mb-4" :title="`One-time password for ${temp.email}`" role="status">
          <template #description>
            <p>Give it to the person by a safe channel. It is shown only now; they must choose their own password at first sign-in.</p>
            <p class="mt-1 font-mono text-base select-all">{{ temp.password }}</p>
            <UButton size="xs" class="mt-2" color="neutral" variant="outline" @click="temp = null">I have passed it on - hide it</UButton>
          </template>
        </UAlert>
        <p v-if="pending">Loading...</p>
        <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
        <div v-else class="table-wrap">
          <table class="data">
            <caption class="sr-only">Accounts</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Vendor</th><th scope="col">Status</th><th scope="col">Last sign-in</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              <tr v-for="u in users" :key="u.id">
                <td>{{ u.name }}</td><td>{{ u.email }}</td><td>{{ ROLE_LABEL[u.role] }}</td>
                <td>{{ u.vendorId ? `${u.vendorId} ${u.vendorName ?? ''}` : '-' }}</td>
                <td><UBadge :color="u.status === 'active' ? 'success' : 'neutral'" variant="subtle">{{ u.status }}</UBadge><span v-if="u.lockedUntil && new Date(u.lockedUntil) > new Date()" class="block text-xs">locked</span></td>
                <td>{{ dateTime(u.lastLoginAt) }}</td>
                <td class="whitespace-nowrap space-x-1">
                  <UButton size="xs" color="neutral" variant="outline" :aria-label="`${u.status === 'active' ? 'Disable' : 'Enable'} ${u.email}`" @click="setStatus(u)">{{ u.status === 'active' ? 'Disable' : 'Enable' }}</UButton>
                  <UButton size="xs" color="neutral" variant="outline" :aria-label="`Reset password of ${u.email}`" @click="reset(u)">Reset password</UButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { createUserSchema, ROLES } from '~~/shared/utils/schemas'

useHead({ title: 'Accounts' })
type U = { id: number, name: string, email: string, role: string, vendorId: string | null, vendorName: string | null, status: string, lockedUntil: string | null, lastLoginAt: string | null }
const { data: users, pending, error, refresh } = await useFetch<U[]>('/api/admin/users')
const { data: vendors } = await useFetch<{ vendorId: string, name: string }[]>('/api/admin/vendors')
const roleOptions = ROLES.map(r => ({ label: ROLE_LABEL[r], value: r }))
const vendorOptions = computed(() => (vendors.value ?? []).map(v => ({ label: `${v.vendorId} ${v.name}`, value: v.vendorId })))
const form = reactive({ name: '', email: '', role: 'supplier' as (typeof ROLES)[number], vendorId: '' })
const err = reactive<Record<string, string | undefined>>({})
const msg = ref('')
const msgOk = ref(true)
const saving = ref(false)
const temp = ref<{ email: string, password: string } | null>(null)
const toast = useToast()

async function create() {
  msg.value = ''
  for (const k of Object.keys(err)) err[k] = undefined
  const r = createUserSchema.safeParse({ ...form, vendorId: form.role === 'supplier' ? form.vendorId || null : null })
  if (!r.success) { for (const i of r.error.issues) err[String(i.path[0])] ??= i.message; return }
  saving.value = true
  try {
    const res = await $fetch<{ temporaryPassword: string }>('/api/admin/users', { method: 'POST', body: r.data })
    temp.value = { email: r.data.email, password: res.temporaryPassword }
    msgOk.value = true
    msg.value = 'Account created.'
    Object.assign(form, { name: '', email: '', vendorId: '' })
    await refresh()
  }
  catch (e) { msgOk.value = false; msg.value = errorText(e) }
  finally { saving.value = false }
}
async function setStatus(u: U) {
  try {
    await $fetch(`/api/admin/users/${u.id}/status`, { method: 'POST', body: { status: u.status === 'active' ? 'disabled' : 'active' } })
    toast.add({ title: `${u.email} ${u.status === 'active' ? 'disabled' : 'enabled'}` })
    await refresh()
  }
  catch (e) { toast.add({ title: errorText(e), color: 'error' }) }
}
async function reset(u: U) {
  try {
    const r = await $fetch<{ temporaryPassword: string }>(`/api/admin/users/${u.id}/reset-password`, { method: 'POST' })
    temp.value = { email: u.email, password: r.temporaryPassword }
    await refresh()
  }
  catch (e) { toast.add({ title: errorText(e), color: 'error' }) }
}
</script>
