<template>
  <div>
    <h1 class="text-2xl font-semibold mb-1">Export approved prices for SAP</h1>
    <p class="text-sm text-(--ui-text-muted) mb-4 max-w-3xl">
      This system never writes to SAP. Make the file <code>SAP_PRICE_UPDATE_&lt;date&gt;.csv</code> (SAP layout: vendor; material; price; currency; per; valid from), key the prices into SAP (ME11/ME12), then
      run the next SAP export and the import: each price found in SAP is marked "in SAP".
    </p>
    <p v-if="pending">Loading...</p>
    <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
    <template v-else-if="data">
      <h2 class="text-lg font-semibold mt-2 mb-2">Waiting for SAP ({{ data.waiting.length }})</h2>
      <p v-if="!data.waiting.length">No approved prices are waiting for SAP.</p>
      <div v-else class="table-wrap mb-4">
        <table class="data">
          <thead><tr><th scope="col">No.</th><th scope="col">Supplier</th><th scope="col">Item</th><th scope="col" class="num">Price</th><th scope="col">Valid from</th><th scope="col">In a file?</th></tr></thead>
          <tbody>
            <tr v-for="w in data.waiting" :key="w.id">
              <td>{{ w.id }}</td><td>{{ w.vendorName }}</td><td>{{ w.materialId }} {{ w.itemName }}</td>
              <td class="num">{{ w.price }} {{ w.currency }} / {{ w.per }}</td><td>{{ w.effectiveDate }}</td><td>{{ w.exported ? 'yes' : 'not yet' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <UButton :disabled="!data.waiting.length" :loading="making" @click="make">Make the SAP file</UButton>
      <UAlert v-if="msg" class="mt-3" :color="msgOk ? 'success' : 'error'" variant="subtle" :title="msg" role="status" />

      <h2 class="text-lg font-semibold mt-8 mb-2">Files made</h2>
      <p v-if="!data.files.length">No files yet.</p>
      <ul v-else class="space-y-1">
        <li v-for="f in data.files" :key="f.id" class="text-sm">
          <a :href="`/api/manager/exports/${f.id}`" class="underline" download>{{ f.fileName }}</a> - {{ f.rows }} price(s), {{ dateTime(f.createdAt) }}
        </li>
      </ul>
      <p v-if="stats?.decisions" class="mt-8 text-sm">Your decisions: {{ stats.decisions }}, average {{ stats.avgSeconds }} s per submission.</p>
    </template>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'Export for SAP' })
const { data, pending, error, refresh } = await useFetch<{ waiting: { id: number, vendorName: string, materialId: string, itemName: string, price: string, currency: string, per: number, effectiveDate: string, exported: boolean }[], files: { id: number, fileName: string, rows: number, createdAt: string }[] }>('/api/manager/exports')
const { data: stats } = await useFetch<{ decisions: number, avgSeconds: number | null }>('/api/manager/stats', { lazy: true })
const making = ref(false)
const msg = ref('')
const msgOk = ref(true)
async function make() {
  making.value = true
  msg.value = ''
  try {
    const r = await $fetch<{ fileName: string, rows: number }>('/api/manager/exports', { method: 'POST' })
    msgOk.value = true
    msg.value = `${r.fileName} was made with ${r.rows} price(s). Download it below.`
    await refresh()
  }
  catch (e) { msgOk.value = false; msg.value = errorText(e) }
  finally { making.value = false }
}
</script>
