<template>
  <p>Loading...</p>
</template>

<script setup lang="ts">
const { user } = useUserSession()
await navigateTo(ROLE_HOME[(user.value as { role: string } | null)?.role ?? ''] ?? '/login', { replace: true })
</script>
