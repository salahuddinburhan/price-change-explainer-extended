import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  ignores: ['installer/stage/**', 'installer/Output/**', 'sample_data/**', 'tests/k6/**'],
  rules: {
    'vue/no-v-html': 'error',
    '@typescript-eslint/no-explicit-any': 'warn',
    'vue/multi-word-component-names': 'off',
  },
})
