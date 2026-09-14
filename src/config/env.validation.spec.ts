import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { validateEnv } from './env.validation';

const baseEnv = {
  MONGO_URI: 'mongodb://localhost:27017/notifications',
  API_KEY_PEPPER: 'a-pepper-long-enough-to-pass',
};

const serviceAccount = {
  type: 'service_account',
  project_id: 'project-gym-e5005',
  private_key_id: 'abc123',
  private_key: '-----BEGIN PRIVATE KEY-----\nMIIfake\n-----END PRIVATE KEY-----\n',
  client_email: 'firebase-adminsdk@project-gym-e5005.iam.gserviceaccount.com',
  client_id: '1234567890',
};

const encode = (value: unknown) =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value), 'utf8').toString('base64');

describe('validateEnv', () => {
  beforeEach(() => {
    // validateEnv logs the formatted error before throwing; keep the output quiet.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a config without a Firebase service account', () => {
    const env = validateEnv({ ...baseEnv });

    expect(env.FIREBASE_SERVICE_ACCOUNT).toBeUndefined();
  });

  it('decodes a valid base64 service account into camelCase credentials', () => {
    const env = validateEnv({
      ...baseEnv,
      FIREBASE_SERVICE_ACCOUNT: encode(serviceAccount),
    });

    expect(env.FIREBASE_SERVICE_ACCOUNT).toEqual({
      projectId: 'project-gym-e5005',
      clientEmail: 'firebase-adminsdk@project-gym-e5005.iam.gserviceaccount.com',
      privateKey: '-----BEGIN PRIVATE KEY-----\nMIIfake\n-----END PRIVATE KEY-----\n',
    });
  });

  it('rejects a service account that is not base64-encoded JSON', () => {
    expect(() =>
      validateEnv({ ...baseEnv, FIREBASE_SERVICE_ACCOUNT: 'this-is-not-base64-json' }),
    ).toThrow('Invalid environment variables');
  });

  it('rejects base64 that decodes to something other than JSON', () => {
    expect(() =>
      validateEnv({ ...baseEnv, FIREBASE_SERVICE_ACCOUNT: encode('plain text, not json') }),
    ).toThrow('Invalid environment variables');
  });

  it('rejects a service account missing private_key', () => {
    const { private_key, ...incomplete } = serviceAccount;

    expect(() =>
      validateEnv({ ...baseEnv, FIREBASE_SERVICE_ACCOUNT: encode(incomplete) }),
    ).toThrow('Invalid environment variables');
  });

  it('rejects a service account missing project_id', () => {
    const { project_id, ...incomplete } = serviceAccount;

    expect(() =>
      validateEnv({ ...baseEnv, FIREBASE_SERVICE_ACCOUNT: encode(incomplete) }),
    ).toThrow('Invalid environment variables');
  });

  it('rejects a service account whose client_email is not an email', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        FIREBASE_SERVICE_ACCOUNT: encode({ ...serviceAccount, client_email: 'not-an-email' }),
      }),
    ).toThrow('Invalid environment variables');
  });

  it('still rejects a config missing MONGO_URI', () => {
    expect(() => validateEnv({ API_KEY_PEPPER: baseEnv.API_KEY_PEPPER })).toThrow(
      'Invalid environment variables',
    );
  });
});
