import { z } from 'zod';

/**
 * Credentials the push channel needs to talk to Firebase Cloud Messaging.
 * Decoded from FIREBASE_SERVICE_ACCOUNT at boot so a malformed secret fails
 * fast instead of surfacing on the first send.
 */
export interface FirebaseServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** Shape of the service account JSON that Firebase hands out (snake_case). */
const serviceAccountJsonSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().min(1),
});

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  MONGO_URI: z.string().url(),
  API_KEY_PEPPER: z.string().min(16, 'Pepper must be at least 16 characters'),
  BULK_MAX_ROWS: z.coerce.number().default(500),
  DELAY_MIN_MS: z.coerce.number().default(5000),
  DELAY_MAX_MS: z.coerce.number().default(30000),
  DAILY_CAP: z.coerce.number().default(500),
  // Circuit Breaker configs
  CB_WHATSAPP_THRESHOLD_PCT: z.coerce.number().default(50),
  CB_WHATSAPP_RESET_TIMEOUT_MS: z.coerce.number().default(30000),
  IP_ALLOWLIST: z.string().optional(),
  /**
   * Base64-encoded Firebase service account JSON. Optional: when absent the
   * service boots normally and the push channel simply is not registered.
   */
  FIREBASE_SERVICE_ACCOUNT: z
    .string()
    .optional()
    .transform((value, ctx): FirebaseServiceAccount | undefined => {
      if (!value) return undefined;

      let decoded: unknown;
      try {
        decoded = JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'FIREBASE_SERVICE_ACCOUNT must be a base64-encoded JSON document',
        });
        return z.NEVER;
      }

      const parsed = serviceAccountJsonSchema.safeParse(decoded);
      if (!parsed.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'FIREBASE_SERVICE_ACCOUNT must contain project_id, a valid client_email and private_key',
        });
        return z.NEVER;
      }

      return {
        projectId: parsed.data.project_id,
        clientEmail: parsed.data.client_email,
        privateKey: parsed.data.private_key,
      };
    }),
});

export type EnvVars = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>) {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    console.error('❌ Invalid environment variables:', result.error.format());
    throw new Error('Invalid environment variables');
  }

  return result.data;
}
