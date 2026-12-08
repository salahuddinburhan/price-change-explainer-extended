<template>
  <div class="space-y-8">
    <section>
      <h1 class="text-2xl font-semibold mb-1">Outbox (simulated email)</h1>
      <p class="text-sm text-(--ui-text-muted) mb-3">The system does not send real email. These are the notifications it would have sent; each user also sees their own on the account page.</p>
      <p v-if="pending">Loading...</p>
      <p v-else-if="!mail?.length">Nothing sent yet.</p>
      <div v-else class="table-wrap">
        <table class="data">
          <thead><tr><th scope="col">When</th><th scope="col">To</th><th scope="col">Subject</th><th scope="col">Message</th></tr></thead>
          <tbody><tr v-for="m in mail" :key="m.id"><td class="whitespace-nowrap">{{ dateTime(m.at) }}</td><td>{{ m.toEmail }}</td><td>{{ m.subject }}</td><td class="text-sm">{{ m.body }}</td></tr></tbody>
        </table>
      </div>
    </section>
    <section>
      <h2 class="text-xl font-semibold mb-1">AI use and cost</h2>
      <p v-if="ai" class="text-sm mb-3">Provider {{ ai.provider }}, model {{ ai.model }}, key {{ ai.keyHint ?? 'not set' }}. Spent today: RM {{ ai.spentTodayMyr }} of the daily cap RM {{ ai.capMyr }} (above it, answers fall back to no AI).</p>
      <div v-if="ai?.calls.length" class="table-wrap">
        <table class="data">
          <thead><tr><th scope="col">When</th><th scope="col">Product</th><th scope="col">Model</th><th scope="col">Outcome</th><th scope="col" class="num">Tokens in/out</th><th scope="col" class="num">ms</th><th scope="col" class="num">RM</th><th scope="col">Check</th></tr></thead>
          <tbody>
            <tr v-for="c in ai.calls" :key="c.id">
              <td class="whitespace-nowrap">{{ dateTime(c.at) }}</td><td>{{ c.productId }} @ {{ c.costingDate }}</td><td>{{ c.model }} / {{ c.promptVersion }}</td>
              <td>{{ c.outcome }}<span v-if="c.fallbackReason" class="block text-xs">{{ c.fallbackReason }}</span></td>
              <td class="num">{{ c.inputTokens ?? '-' }}/{{ c.outputTokens ?? '-' }}</td><td class="num">{{ c.latencyMs ?? '-' }}</td><td class="num">{{ c.costMyr ?? '-' }}</td><td class="text-xs break-all max-w-64">{{ c.validation }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-sm">No AI calls yet.</p>
    </section>
  </div>
</template>

<script setup lang="ts">
useHead({ title: 'Outbox & AI use' })
const { data: mail, pending } = await useFetch<{ id: number, at: string, toEmail: string, subject: string, body: string }[]>('/api/admin/outbox')
const { data: ai } = await useFetch<{ spentTodayMyr: string, capMyr: string, model: string, provider: string, keyHint: string | null, calls: { id: number, at: string, productId: string, costingDate: string, model: string, promptVersion: string, outcome: string, fallbackReason: string | null, inputTokens: number | null, outputTokens: number | null, latencyMs: number | null, costMyr: string | null, validation: string }[] }>('/api/admin/ai-usage')
</script>
