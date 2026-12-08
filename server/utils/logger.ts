// Structured JSON logs to the console (pino). Every request line carries a request ID.
// Secrets and personal data are redacted; request bodies are never logged.
import pino from 'pino'

export const logger = pino({
  level: process.env.NUXT_LOG_LEVEL || 'info',
  base: { app: 'price-change-explainer-extended' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['password', '*.password', 'newPassword', 'currentPassword', 'apiKey', '*.apiKey', 'llmApiKey', 'authorization', 'cookie',
      'headers.authorization', 'headers.cookie', 'email', '*.email', 'temporaryPassword', '*.temporaryPassword', 'appSecret'],
    censor: '[redacted]',
  },
})
