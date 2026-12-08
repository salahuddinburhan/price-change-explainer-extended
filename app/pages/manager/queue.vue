<template>
  <div>
    <h1 class="text-2xl font-semibold mb-1">Approval queue</h1>
    <p class="text-sm text-(--ui-text-muted) mb-4">Pending submissions, large changes first (more than {{ data?.largeChangePct ?? 30 }}% from the latest price). Approve, or reject with a reason; the supplier is notified.</p>
    <p v-if="pending">Loading...</p>
    <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
    <p v-else-if="!data?.queue.length">Nothing to review. New submissions appear here.</p>
    <div v-else class="space-y-4">
      <UCard v-for="s in data.queue" :key="s.id" as="article" :class="s.flagged ? 'ring-2 ring-(--ui-warning)' : ''">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="font-semibold">
              <span class="sr-only">Submission </span>#{{ s.id }} {{ s.vendorName }}: {{ s.materialId }} {{ s.itemName }}
            </h2>
            <p class="text-sm text-(--ui-text-muted)">Submitted {{ dateTime(s.createdAt) }}, effective {{ s.effectiveDate }}</p>
          </div>
          <UBadge v-if="s.flagged" color="warning" variant="solid">Large change</UBadge>
        </div>
        <p class="mt-3 text-lg">
          <span>{{ s.previousPrice ? `${s.previousPrice} ${s.previousCurrency} / ${s.previousPer}` : 'no earlier price' }}</span>
          <span aria-hidden="true"> → </span><span class="sr-only"> to </span>
          <strong>{{ s.price }} {{ s.currency }} / {{ s.per }}</strong>
          <span v-if="s.changePct" class="ml-2 text-sm" :class="Number(s.changePct) > 0 ? 'text-red-800' : 'text-green-800'">{{ Number(s.changePct) > 0 ? '▲ +' : '▼ ' }}{{ s.changePct }}%</span>
        </p>
        <p v-if="s.previousSource" class="text-xs text-(--ui-text-muted)">Latest price from {{ s.previousSource }}; % compared in MYR per unit.</p>
        <blockquote class="mt-3 border-l-4 border-(--ui-border-accented) pl-3 whitespace-pre-wrap break-words">{{ s.reason }}</blockquote>
        <UAlert v-if="s.reasonLooksVague" class="mt-2" color="warning" variant="subtle" title="The reason looks vague." description="Ask the supplier for a specific reason, or reject it with a note." />

        <fieldset class="mt-4">
          <legend class="text-sm font-medium mb-1">Is this reason clear?</legend>
          <div class="flex flex-col sm:flex-row gap-2 sm:gap-6">
            <UCheckbox v-model="state(s.id).checklist.reasonClear" label="Says what changed and why" />
            <UCheckbox v-model="state(s.id).checklist.matchesDirection" :label="`Fits the direction (${s.direction})`" />
            <UCheckbox v-model="state(s.id).checklist.dateSensible" label="Date and unit (per) look right" />
          </div>
        </fieldset>
        <div class="mt-4 grid gap-3 md:grid-cols-[1fr_auto] items-end">
          <UFormField :label="`Rejection reason (required to reject #${s.id})`" :name="`reject-${s.id}`" :error="state(s.id).error">
            <UInput v-model="state(s.id).reason" class="w-full" @focus="opened(s.id)" />
          </UFormField>
          <div class="flex gap-2">
            <UButton color="success" :loading="state(s.id).busy === 'approved'" @click="act(s.id, 'approved')">Approve</UButton>
            <UButton color="error" variant="outline" :loading="state(s.id).busy === 'rejected'" @click="act(s.id, 'rejected')">Reject</UButton>
          </div>
        </div>
      </UCard>
    </div>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'Approval queue' })
type Q = { id: number, vendorName: string, materialId: string, itemName: string, price: string, currency: string, per: number, effectiveDate: string, reason: string, createdAt: string, previousPrice: string | null, previousCurrency: string | null, previousPer: number | null, previousSource: string | null, changePct: string | null, flagged: boolean, reasonLooksVague: boolean, direction: string }
const { data, pending, error, refresh } = await useFetch<{ queue: Q[], largeChangePct: number }>('/api/manager/queue')
const toast = useToast()
const states = reactive<Record<number, { reason: string, error?: string, busy?: string, started: number, checklist: { reasonClear: boolean, matchesDirection: boolean, dateSensible: boolean } }>>({})
const state = (id: number) => (states[id] ??= { reason: '', started: Date.now(), checklist: { reasonClear: false, matchesDirection: false, dateSensible: false } })
const openedIds = new Set<number>()
function opened(id: number) {
  if (openedIds.has(id)) return
  openedIds.add(id)
  $fetch(`/api/manager/queue/${id}/open`, { method: 'POST' }).catch(() => {})
}
onMounted(() => { for (const q of data.value?.queue ?? []) { state(q.id); opened(q.id) } })

async function act(id: number, decision: 'approved' | 'rejected') {
  const st = state(id)
  st.error = undefined
  if (decision === 'rejected' && st.reason.trim().length < 5) { st.error = 'Give a reason for the rejection (at least 5 characters).'; return }
  st.busy = decision
  try {
    await $fetch('/api/manager/decisions', { method: 'POST', body: { submissionId: id, decision, reason: decision === 'rejected' ? st.reason.trim() : st.reason.trim(), secondsSpent: Math.round((Date.now() - st.started) / 1000), checklist: st.checklist } })
    toast.add({ title: `Submission ${id} ${decision}`, color: decision === 'approved' ? 'success' : 'neutral' })
    await refresh()
  }
  catch (e) { st.error = errorText(e) }
  finally { st.busy = undefined }
}
</script>
