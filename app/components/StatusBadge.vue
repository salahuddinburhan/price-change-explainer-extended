<template>
  <UBadge :color="color" variant="subtle" class="capitalize">{{ status }}</UBadge>
</template>

<script setup lang="ts">
const props = defineProps<{ status: string }>()
const color = computed(() => ({ 'pending': 'warning', 'approved': 'info', 'effective': 'success', 'in SAP': 'success', 'rejected': 'error' } as const)[props.status] ?? 'neutral')
</script>
