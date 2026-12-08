<template>
  <UApp :toaster="{ position: 'top-right' }">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>

<script setup lang="ts">
useHead({ htmlAttrs: { lang: 'en' }, titleTemplate: t => (t ? `${t} - Price Change Explainer` : 'Price Change Explainer') })
// Marks the page as interactive (used by the end-to-end tests to avoid typing before hydration).
onMounted(() => { document.documentElement.dataset.ready = 'true' })
</script>
