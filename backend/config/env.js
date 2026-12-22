import 'dotenv/config'
import { z } from 'zod'

export const env = z.object({
  PORT: z.coerce.number().int().min(1).max(65535),
  CLIENT_ORIGIN: z.string().url().refine(s => new URL(s).origin === s),
  JWT_SECRET: z.string().trim().min(48),
  JWT_EXPIRES_IN: z.string().trim().regex(/^\d+(?:s|m|h|d)$/).default('1h'),
  GOOGLE_CLIENT_ID:z.string().trim().min(1).optional(),
  DEMO_ACCOUNTS_ENABLED:z.enum(['true','false']).default('false'),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/.+/),
  REDIS_URL: z.string().url(),
  SMTP_URL:z.string().optional(),
  SMTP_FROM:z.string().optional(),
  RABBITMQ_URL: z.string().url()
}).parse(process.env)

