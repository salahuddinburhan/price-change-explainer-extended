<template>
  <div>
    <h1 class="text-2xl font-semibold mb-1">Audit log</h1>
    <p class="text-sm text-(--ui-text-muted) mb-4">Read only. Every sign-in, submission, decision, price change, account change and export. The database refuses any change or deletion of these records.</p>
    <form class="flex items-end gap-2 mb-3" @submit.prevent="apply">
      <UFormField label="Action starts with" name="action"><UInput v-model="filter" placeholder="e.g. login or submission" class="w-64" /></UFormField>
      <UButton type="submit" color="neutral" variant="outline">Filter</UButton>
    </form>
    <p v-if="pending">Loading...</p>
    <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
    <p v-else-if="!data?.rows.length">No entries.</p>
    <div v-else class="table-wrap">
      <table class="data">
        <caption class="sr-only">Audit log entries, newest first</caption>
        <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Entity</th><th scope="col">Old</th><th scope="col">New</th><th scope="col">Reason</th><th scope="col">Request</th></tr></thead>
        <tbody>
          <tr v-for="r in data.rows" :key="r.id">
            <td class="whitespace-nowrap">{{ dateTime(r.at) }}</td><td>{{ r.userEmail ?? '-' }}</td><td>{{ r.action }}</td><td>{{ r.entity }} {{ r.entityId ?? '' }}</td>
            <td class="text-xs break-all max-w-48">{{ r.oldValue }}</td><td class="text-xs break-all max-w-64">{{ r.newValue }}</td><td class="text-xs max-w-48">{{ r.reason }}</td><td class="text-xs">{{ r.requestId?.slice(0, 8) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <UButton v-if="data?.next" class="mt-3" color="neutral" variant="outline" @click="before = data.next">Older entries</UButton>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'Audit log' })
const filter = ref('')
const action = ref('')
const before = ref<number | null>(null)
const { data, pending, error } = await useFetch<{ rows: { id: number, at: string, userEmail: string | null, action: string, entity: string, entityId: string | null, oldValue: string | null, newValue: string | null, reason: string | null, requestId: string | null }[], next: number | null }>('/api/admin/audit', { query: { action, before } })
function apply() { before.value = null; action.value = filter.value.trim() }
</script>
