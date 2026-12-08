<template>
  <div>
    <h1 class="text-2xl font-semibold mb-1">My submissions</h1>
    <p class="text-sm text-(--ui-text-muted) mb-4">Everything your company submitted, newest first. Nothing is overwritten: a new price is a new submission.</p>
    <p v-if="pending">Loading...</p>
    <UAlert v-else-if="error" color="error" variant="subtle" :title="errorText(error)" />
    <div v-else-if="!rows?.length" class="space-y-3">
      <p>You have not submitted any prices yet.</p>
      <UButton to="/supplier/submit">Submit a price</UButton>
    </div>
    <div v-else class="table-wrap">
      <table class="data">
        <caption class="sr-only">Your price submissions</caption>
        <thead>
          <tr><th scope="col">No.</th><th scope="col">Submitted</th><th scope="col">Item</th><th scope="col" class="num">Price</th><th scope="col">Effective</th><th scope="col">Reason</th><th scope="col">Status</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id">
            <td>{{ r.id }}</td>
            <td>{{ dateTime(r.createdAt) }}</td>
            <td>{{ r.materialId }} {{ r.itemName }}</td>
            <td class="num">{{ r.price }} {{ r.currency }} / {{ r.per }}<br><span v-if="r.changePct" class="text-xs">{{ Number(r.changePct) > 0 ? '+' : '' }}{{ r.changePct }}%</span></td>
            <td>{{ r.effectiveDate }}</td>
            <td class="max-w-xs whitespace-pre-wrap break-words">{{ r.reason }}</td>
            <td>
              <StatusBadge :status="r.status" />
              <p v-if="r.decisionReason" class="text-xs mt-1">Manager: {{ r.decisionReason }}</p>
              <p v-if="r.flagged" class="text-xs mt-1">Large change</p>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'My submissions' })
const { data: rows, pending, error } = await useFetch<{ id: number, createdAt: string, materialId: string, itemName: string, price: string, currency: string, per: number, effectiveDate: string, reason: string, status: string, changePct: string | null, flagged: boolean, decisionReason: string | null }[]>('/api/supplier/history')
</script>
