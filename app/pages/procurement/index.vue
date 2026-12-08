<template>
  <div>
    <h1 class="text-2xl font-semibold mb-1">Why did the price change?</h1>
    <p class="text-sm text-(--ui-text-muted) mb-4 max-w-3xl">Choose a product. It is compared with last year's BOM (FY2025), today's SAP cost, and re-costed with the prices suppliers submitted and the item manager approved. Material cost only, in MYR.</p>

    <UAlert v-if="prodError" color="error" variant="subtle" :title="errorText(prodError)" />
    <form class="flex flex-wrap items-end gap-3 mb-6" @submit.prevent="load">
      <UFormField label="Product" name="product" required>
        <USelect v-model="productId" :items="productOptions" placeholder="Choose a product" class="w-80 max-w-full" :loading="prodPending" @update:model-value="onProduct" />
      </UFormField>
      <UFormField label="Re-cost on (Malaysia time)" name="date" help="Approved prices effective on or before this date are used.">
        <UInput v-model="date" type="date" class="w-48" />
      </UFormField>
      <UButton type="submit" :disabled="!productId" :loading="loading">Show</UButton>
    </form>

    <UAlert v-if="cmpError" color="error" variant="subtle" :title="cmpError" role="alert" />
    <p v-else-if="loading">Re-costing...</p>
    <p v-else-if="!cmp">Choose a product to see what changed.</p>

    <template v-if="cmp && !loading">
      <section aria-labelledby="headline" class="grid gap-3 sm:grid-cols-3 mb-6">
        <h2 id="headline" class="sr-only">Cost headline</h2>
        <UCard><p class="text-sm">Last year (FY2025, {{ cmp.oldCostingDate }})</p><p class="text-2xl font-semibold">RM {{ money(cmp.totals.old) }}</p></UCard>
        <UCard><p class="text-sm">Today's SAP cost ({{ cmp.sapCostingDate }})</p><p class="text-2xl font-semibold">RM {{ money(cmp.totals.sap) }}</p><p class="text-sm">{{ signed(cmp.totals.oldToSap) }} vs last year</p></UCard>
        <UCard><p class="text-sm">Re-costed with approved prices ({{ cmp.costingDate }})</p><p class="text-2xl font-semibold">RM {{ money(cmp.totals.recost) }}</p>
          <p class="text-sm font-medium" :class="Number(cmp.totals.change) > 0 ? 'text-red-800' : 'text-green-800'">{{ Number(cmp.totals.change) > 0 ? '▲' : '▼' }} {{ signed(cmp.totals.change) }} ({{ cmp.totals.pct }}%) vs last year</p>
          <p class="text-xs">{{ cmp.submissionsApplied }} approved submission(s) applied</p></UCard>
      </section>

      <section aria-labelledby="ai" class="mb-8">
        <div class="flex flex-wrap items-center gap-3 mb-2">
          <h2 id="ai" class="text-lg font-semibold">Explanation</h2>
          <UButton size="sm" :loading="explaining" :disabled="explaining" @click="explainNow">{{ answer ? 'Explain again' : 'Explain with AI' }}</UButton>
        </div>
        <p v-if="explaining" role="status" aria-live="polite" class="text-sm">{{ progress }} ({{ elapsed }} s)</p>
        <UAlert v-if="explainError" color="error" variant="subtle" :title="explainError" role="alert" />
        <div v-if="answer" class="space-y-4">
          <UAlert v-if="answer.mode === 'fallback'" color="warning" variant="subtle" title="Answer without AI" :description="answer.fallbackReason" />
          <p class="text-base">{{ answer.summary }}</p>
          <div v-for="t in answer.themes" :key="t.theme" class="border border-(--ui-border) rounded-md p-3">
            <h3 class="font-semibold capitalize">{{ t.theme }}</h3>
            <p class="text-sm mb-2">{{ t.explanation }}</p>
            <ul class="space-y-2">
              <li v-for="q in t.quotes" :key="q.sourceId + q.quote" class="text-sm">
                <q class="italic">{{ q.quote }}</q>
                <span> - {{ q.supplier }}, {{ q.itemId }} {{ q.itemName }}, effective {{ q.date }}</span>
                <a :href="`#src-${q.sourceId}`" class="ml-1 underline">[{{ q.sourceId }}]</a>
                <UBadge v-if="q.kind === 'price_list'" size="sm" color="neutral" variant="subtle" class="ml-1">legacy price list</UBadge>
              </li>
            </ul>
          </div>
          <div class="grid gap-4 md:grid-cols-2">
            <UCard>
              <template #header><h3 class="font-semibold">Unexplained</h3></template>
              <p v-if="!answer.unexplained.length" class="text-sm">Every changed item has a reason.</p>
              <ul v-else class="text-sm list-disc pl-5 space-y-1"><li v-for="u in answer.unexplained" :key="u.itemId">{{ u.itemId }} {{ u.itemName }}: {{ u.note }}</li></ul>
            </UCard>
            <UCard>
              <template #header><h3 class="font-semibold">Warnings</h3></template>
              <ul class="text-sm list-disc pl-5 space-y-1">
                <li v-for="w in answer.warnings" :key="w">{{ w }}</li>
                <li v-for="f in answer.fxNotes" :key="f">Exchange rate (calculated, not a reason given): {{ f }}</li>
                <li v-for="u in answer.unverified" :key="u">Removed by the checker: {{ u }}</li>
                <li v-if="!answer.warnings.length && !answer.fxNotes.length && !answer.unverified.length">None.</li>
              </ul>
            </UCard>
          </div>
          <p class="text-xs text-(--ui-text-muted)">
            <template v-if="answer.mode === 'ai'">Model {{ answer.model }}, prompt {{ answer.promptVersion }}, {{ answer.latencyMs }} ms, {{ answer.inputTokens }}/{{ answer.outputTokens }} tokens, about RM {{ answer.costMyr }}. </template>
            Every quote was checked against the stored reason; the AI cannot add reasons that are not in the data.
          </p>
        </div>
      </section>

      <section aria-labelledby="items">
        <h2 id="items" class="text-lg font-semibold mb-2">Items: what changed and how much each contributes</h2>
        <div class="table-wrap">
          <table class="data">
            <caption class="sr-only">Contribution of each item to the change, in MYR</caption>
            <thead>
              <tr><th scope="col">Item</th><th scope="col" class="num">FY2025</th><th scope="col" class="num">SAP now</th><th scope="col" class="num">Re-costed</th><th scope="col" class="num">Change</th><th scope="col" class="num">% of change</th><th scope="col">Reasons</th></tr>
            </thead>
            <tbody>
              <tr v-for="i in sortedItems" :key="i.itemNo">
                <td>{{ i.materialId }} {{ i.description }}<br><span class="text-xs">qty {{ i.qty }}</span></td>
                <td class="num">{{ money(i.old) }}</td><td class="num">{{ money(i.sap) }}</td><td class="num">{{ money(i.recost) }}</td>
                <td class="num font-medium" :class="i.direction === 'up' ? 'text-red-800' : i.direction === 'down' ? 'text-green-800' : ''">
                  <span aria-hidden="true">{{ i.direction === 'up' ? '▲' : i.direction === 'down' ? '▼' : '' }}</span>
                  <span class="sr-only">{{ i.direction === 'none' ? 'no change' : i.direction }}</span> {{ signed(i.change) }}
                </td>
                <td class="num">{{ i.pctOfTotal ? `${i.pctOfTotal}%` : '-' }}</td>
                <td class="text-xs">
                  <span v-if="i.reasonStatus === 'unexplained'" class="font-medium">no reason recorded</span>
                  <span v-else-if="i.reasonStatus === 'fx_only'">exchange rate only</span>
                  <a v-for="id in i.sourceIds" :key="id" :href="`#src-${id}`" class="underline mr-1">{{ id }}</a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="sources" class="mt-8">
        <h2 id="sources" class="text-lg font-semibold mb-2">Sources</h2>
        <p class="text-sm mb-2">SUB = approved supplier submission (supplier and effective date). PL = legacy price-list remark (file, sheet, row).</p>
        <ul class="text-sm space-y-1">
          <li v-for="s in sourceList" :id="`src-${s.id}`" :key="s.id" tabindex="-1">
            <strong>{{ s.id }}</strong> {{ s.supplier }}, item {{ s.itemId }}, effective {{ s.date }}: <q>{{ s.reason || '(blank)' }}</q>
            <span class="text-(--ui-text-muted)"> - {{ s.ref }}<template v-if="s.status !== 'explained'"> [{{ s.status }}]</template><template v-if="s.kind === 'submission'">{{ s.inSap ? ' [in SAP]' : ' [not yet in SAP]' }}</template></span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'Why did the price change?' })
type Item = { itemNo: string, materialId: string, description: string, qty: string, old: string | null, sap: string, recost: string, change: string, pctOfTotal: string | null, direction: 'up' | 'down' | 'none', reasonStatus: string, sourceIds: string[] }
type Src = { id: string, kind: string, itemId: string, supplier: string, date: string, reason: string, status: string, ref: string, inSap: boolean | null }
type Cmp = { productId: string, costingDate: string, sapCostingDate: string, oldCostingDate: string, totals: Record<string, string>, items: Item[], sources: Record<string, Src>, submissionsApplied: number }
type Answer = { mode: string, summary: string, themes: { theme: string, explanation: string, quotes: { itemId: string, itemName: string, supplier: string, date: string, quote: string, sourceId: string, kind: string }[] }[], unexplained: { itemId: string, itemName: string, note: string }[], warnings: string[], unverified: string[], fxNotes: string[], fallbackReason: string, model: string, promptVersion: string, latencyMs: number, inputTokens: number, outputTokens: number, costMyr: string }

const { data: products, pending: prodPending, error: prodError } = await useFetch<{ productId: string, description: string, defaultDate: string }[]>('/api/procurement/products')
const productOptions = computed(() => (products.value ?? []).map(p => ({ label: `${p.productId} ${p.description}`, value: p.productId })))
const productId = ref('')
const date = ref('')
const cmp = ref<Cmp | null>(null)
const cmpError = ref('')
const loading = ref(false)
const answer = ref<Answer | null>(null)
const explaining = ref(false)
const explainError = ref('')
const progress = ref('')
const elapsed = ref(0)

const sortedItems = computed(() => [...(cmp.value?.items ?? [])].sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change))))
const sourceList = computed(() => Object.values(cmp.value?.sources ?? {}).sort((a, b) => (a.kind === b.kind ? a.id.localeCompare(b.id, 'en', { numeric: true }) : a.kind === 'submission' ? -1 : 1)))

function onProduct(v: string) {
  date.value = products.value?.find(p => p.productId === v)?.defaultDate ?? ''
  load()
}
async function load() {
  if (!productId.value) return
  loading.value = true
  cmpError.value = ''
  answer.value = null
  try { cmp.value = await $fetch<Cmp>('/api/procurement/compare', { query: { productId: productId.value, date: date.value || undefined } }) }
  catch (e) { cmp.value = null; cmpError.value = errorText(e) }
  finally { loading.value = false }
}

let es: EventSource | null = null
let timer: ReturnType<typeof setInterval> | null = null
function stop() {
  es?.close(); es = null
  if (timer) clearInterval(timer)
  timer = null
  explaining.value = false
}
function explainNow() {
  if (!cmp.value) return
  stop()
  explaining.value = true
  explainError.value = ''
  answer.value = null
  progress.value = 'Starting...'
  elapsed.value = 0
  const t0 = Date.now()
  timer = setInterval(() => { elapsed.value = Math.round((Date.now() - t0) / 1000) }, 500)
  const qs = new URLSearchParams({ productId: cmp.value.productId, date: cmp.value.costingDate })
  es = new EventSource(`/api/procurement/explain?${qs}`)
  es.addEventListener('status', (e) => { progress.value = JSON.parse((e as MessageEvent).data).message })
  es.addEventListener('result', (e) => { answer.value = JSON.parse((e as MessageEvent).data).answer; stop() })
  es.addEventListener('failure', (e) => { explainError.value = JSON.parse((e as MessageEvent).data).message; stop() })
  es.onerror = () => { if (explaining.value && !answer.value) explainError.value = 'The connection was lost before the answer arrived. Try again.'; stop() }
}
onBeforeUnmount(stop)
</script>
