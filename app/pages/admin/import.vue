<template>
  <div>
    <h1 class="text-2xl font-semibold mb-1">Import & data</h1>
    <p class="text-sm text-(--ui-text-muted) mb-4 max-w-3xl">Reads the SAP export folder and the company files folder (read only) and refreshes this system's copy in one step. Safe to run again. Items or suppliers that SAP does not know are flagged here, never dropped. Approved prices found in a new SAP export are marked "in SAP".</p>
    <UAlert v-for="p in data?.folderProblems ?? []" :key="p" color="error" variant="subtle" class="mb-2" :title="p" />
    <UButton :loading="running" @click="run">Run the import now</UButton>
    <UAlert v-if="msg" class="mt-3" :color="msgOk ? 'success' : 'error'" variant="subtle" :title="msg" role="status" />
    <p v-if="pending" class="mt-4">Loading...</p>
    <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" class="mt-4" />
    <template v-else-if="data">
      <h2 class="text-lg font-semibold mt-6 mb-2">Re-costing check (no submissions applied)</h2>
      <p class="text-sm mb-2">Our costing must reproduce SAP's costed BOM for every product before any submission is used.</p>
      <p v-if="!data.reproduction.length">Nothing imported yet.</p>
      <div v-else class="table-wrap">
        <table class="data">
          <thead><tr><th scope="col">Product</th><th scope="col" class="num">Lines</th><th scope="col" class="num">Unit cost exact</th><th scope="col" class="num">SAP total</th><th scope="col" class="num">Our total</th><th scope="col">Result</th></tr></thead>
          <tbody>
            <tr v-for="r in data.reproduction" :key="r.productId">
              <td>{{ r.productId }}</td><td class="num">{{ r.lines }}</td><td class="num">{{ r.unitExact }}</td><td class="num">{{ r.sapTotal }}</td><td class="num">{{ r.ourTotal }}</td>
              <td><UBadge :color="r.ok ? 'success' : 'error'" variant="subtle">{{ r.ok ? 'reproduces SAP' : 'differs' }}</UBadge><span v-if="r.misses.length" class="block text-xs">{{ r.misses.slice(0, 3).join('; ') }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 class="text-lg font-semibold mt-6 mb-2">Import runs</h2>
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th scope="col">Run</th><th scope="col">Started</th><th scope="col">Status</th><th scope="col" class="num">Files</th><th scope="col">Rows</th><th scope="col" class="num">Flags</th><th scope="col" class="num">Now in SAP</th></tr></thead>
          <tbody>
            <tr v-for="r in data.runs" :key="r.id">
              <td>{{ r.id }}</td><td>{{ dateTime(r.startedAt) }}</td><td>{{ r.status }}<span v-if="r.error" class="block text-xs">{{ r.error }}</span></td><td class="num">{{ r.files }}</td>
              <td class="text-xs">{{ Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(', ') }}</td><td class="num">{{ r.flagsCount }}</td><td class="num">{{ r.reconciled }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 class="text-lg font-semibold mt-6 mb-2">Flags of the latest run ({{ data.flags.length }})</h2>
      <USelect v-model="kind" :items="kindOptions" class="w-72 mb-2" aria-label="Filter flags by kind" />
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th scope="col">Kind</th><th scope="col">Severity</th><th scope="col">What</th><th scope="col">Where</th></tr></thead>
          <tbody>
            <tr v-for="f in shownFlags" :key="f.id"><td>{{ f.kind }}</td><td>{{ f.severity }}</td><td>{{ f.message }}</td><td class="text-xs break-all">{{ f.sourceRef }}</td></tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'Import & data' })
type F = { id: number, kind: string, severity: string, message: string, sourceRef: string }
const { data, pending, error, refresh } = await useFetch<{ runs: { id: number, startedAt: string, status: string, error: string | null, files: number, counts: Record<string, number>, flagsCount: number, reconciled: number }[], flags: F[], reproduction: { productId: string, lines: number, unitExact: number, sapTotal: string, ourTotal: string, ok: boolean, misses: string[] }[], folderProblems: string[] }>('/api/admin/import')
const kind = ref('all')
const kindOptions = computed(() => ['all', ...new Set((data.value?.flags ?? []).map(f => f.kind))])
const shownFlags = computed(() => (data.value?.flags ?? []).filter(f => kind.value === 'all' || f.kind === kind.value))
const running = ref(false)
const msg = ref('')
const msgOk = ref(true)
async function run() {
  running.value = true
  msg.value = ''
  try {
    const r = await $fetch<{ status: string, flags: number, reconciled: number, error?: string }>('/api/admin/import', { method: 'POST' })
    msgOk.value = r.status === 'ok'
    msg.value = r.status === 'ok' ? `Import finished: ${r.flags} flag(s), ${r.reconciled} approved price(s) now found in SAP.` : `Import failed: ${r.error}`
    await refresh()
  }
  catch (e) { msgOk.value = false; msg.value = errorText(e) }
  finally { running.value = false }
}
</script>
