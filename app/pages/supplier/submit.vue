<template>
  <div class="max-w-2xl">
    <h1 class="text-2xl font-semibold mb-1">Submit a new price</h1>
    <p class="text-sm text-(--ui-text-muted) mb-6">You can submit prices only for the items you supply. Every change needs a reason; the item manager checks it before the price is used.</p>

    <p v-if="pending">Loading your items...</p>
    <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
    <UAlert v-else-if="!data?.items.length" color="warning" variant="subtle" title="No items are linked to your company yet." description="Ask the administrator to check your account." />
    <UCard v-else>
      <form novalidate class="space-y-5" @submit.prevent="submit">
        <UFormField label="Item" name="materialId" :error="err.materialId" required>
          <USelect v-model="form.materialId" :items="itemOptions" placeholder="Choose an item" class="w-full" @update:model-value="loadLatest" />
        </UFormField>
        <p v-if="latest" class="text-sm" aria-live="polite">
          Current price: <strong>{{ latest.price }} {{ latest.currency }}</strong> per {{ latest.per }} (since {{ latest.effectiveDate }}).
        </p>
        <div class="grid gap-4 sm:grid-cols-3">
          <UFormField label="New price" name="price" :error="err.price" help="For example 12.50" required>
            <UInput v-model="form.price" inputmode="decimal" autocomplete="off" class="w-full" />
          </UFormField>
          <UFormField label="Currency" name="currency" :error="err.currency" required>
            <USelect v-model="form.currency" :items="CURRENCIES as unknown as string[]" class="w-full" />
          </UFormField>
          <UFormField label="Price per (units)" name="per" :error="err.per" required>
            <USelect v-model="form.per" :items="[{ label: '1 unit', value: 1 }, { label: '100 units', value: 100 }, { label: '1000 units', value: 1000 }]" class="w-full" />
          </UFormField>
        </div>
        <UFormField label="Effective date" name="effectiveDate" :error="err.effectiveDate" help="The price applies from 00:00 Malaysia time on this date." required>
          <UInput v-model="form.effectiveDate" type="date" :min="today" class="w-full sm:w-60" />
        </UFormField>
        <UFormField label="Reason for the change" name="reason" :error="err.reason" help="Say what changed and why, e.g. 'Copper (LME) price up 9% since June'. At least 10 characters." required>
          <UTextarea v-model="form.reason" :rows="3" :maxlength="1000" class="w-full" />
        </UFormField>
        <UAlert v-if="unitChanged" color="warning" variant="subtle" :title="`Your current price is in ${latest!.currency} per ${latest!.per}. You changed the currency or unit.`" description="Check this is intended. The % change is worked out in MYR per unit." />
        <UAlert v-if="bigChange" color="warning" variant="subtle" :title="`This is a change of ${bigChange}% from your current price.`" description="Changes above the limit are flagged for the item manager. Please make the reason specific." />
        <UAlert v-if="serverError" color="error" variant="subtle" :title="serverError" role="alert" />
        <UAlert v-if="done" color="success" variant="subtle" role="status" :title="done" />
        <div class="flex gap-3">
          <UButton type="submit" :loading="saving">Submit price</UButton>
          <UButton to="/supplier/history" color="neutral" variant="outline">My submissions</UButton>
        </div>
      </form>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { submissionSchema } from '~~/shared/utils/schemas'
import { CURRENCIES } from '~~/shared/utils/money'
import { todayMyt } from '~~/shared/utils/dates'

useHead({ title: 'Submit a price' })
const today = todayMyt()
const { data, pending, error } = await useFetch<{ items: { materialId: string, description: string }[], largeChangePct: number }>('/api/supplier/items')
const itemOptions = computed(() => (data.value?.items ?? []).map(i => ({ label: `${i.materialId} ${i.description}`, value: i.materialId })))
const blank = () => ({ materialId: '', price: '', currency: 'MYR', per: 1 as 1 | 100 | 1000, effectiveDate: '', reason: '', idempotencyKey: newKey() })
const form = reactive(blank())
const err = reactive<Record<string, string | undefined>>({})
const serverError = ref('')
const done = ref('')
const saving = ref(false)
const latest = ref<{ price: string, currency: string, per: number, effectiveDate: string } | null>(null)

async function loadLatest() {
  latest.value = null
  if (!form.materialId) return
  try { latest.value = (await $fetch<{ latest: typeof latest.value }>('/api/supplier/latest-price', { query: { materialId: form.materialId } })).latest }
  catch { latest.value = null }
  // Start from the current currency and unit, so "2.95" is not read as MYR when the price is in USD.
  const l = latest.value as { currency: string, per: number } | null
  if (l) {
    form.currency = l.currency
    form.per = l.per as 1 | 100 | 1000
  }
}
const unitChanged = computed(() => !!latest.value && (latest.value.currency !== form.currency || latest.value.per !== form.per))
const bigChange = computed(() => {
  const l = latest.value
  if (!l || !form.price || l.currency !== form.currency || Number.isNaN(Number(form.price))) return null
  const pct = ((Number(form.price) / form.per) / (Number(l.price) / l.per) - 1) * 100
  return Math.abs(pct) > (data.value?.largeChangePct ?? 30) ? pct.toFixed(1) : null
})

async function submit() {
  serverError.value = done.value = ''
  for (const k of Object.keys(err)) err[k] = undefined
  const r = submissionSchema.safeParse(form)
  if (!r.success) {
    for (const i of r.error.issues) err[String(i.path[0])] ??= i.message
    return
  }
  saving.value = true
  try {
    const res = await $fetch<{ id: number, duplicate: boolean, flagged: boolean, changePct: string | null }>('/api/supplier/submissions', { method: 'POST', body: r.data })
    done.value = res.duplicate
      ? `This submission was already received (number ${res.id}).`
      : `Submission ${res.id} was sent to the item manager${res.flagged ? ' and flagged as a large change' : ''}. You can follow it under My submissions.`
    Object.assign(form, blank())
    latest.value = null
  }
  catch (e) {
    serverError.value = errorText(e)
    const field = (e as { data?: { data?: { field?: string } } }).data?.data?.field
    if (field) err[field] = serverError.value
  }
  finally { saving.value = false }
}
</script>
