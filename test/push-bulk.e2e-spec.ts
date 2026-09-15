import { Test, TestingModule } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app/app.module';
import { configureApp } from '../src/app/configure-app';
import { ApiKeyService } from '../src/contexts/api-keys/api-key.service';
import { Job } from '../src/contexts/notifications/job.schema';

/**
 * End-to-end contract for addressing push through the bulk endpoint. The send
 * itself is asynchronous, so what matters here is that the request is accepted,
 * authorized and lands as push-shaped jobs in the queue.
 */
describe('POST /notifications/bulk-direct (push) (e2e)', () => {
  let app: NestFastifyApplication;
  let jobModel: Model<Job>;
  let bulkKey: string;
  let sendOnlyKey: string;

  const TOKENS = [
    'fGx9_kQ2:APA91bH-token-one',
    'dQw4_w9Wg:APA91bX-token-two',
    'zXc1_vBn3:APA91bZ-token-three',
  ];

  /**
   * Mongoose 9 no longer casts a plain string to ObjectId inside a query
   * filter, so a batch id read back from JSON has to be converted explicitly.
   */
  const jobsOfBatch = (batchId: string) =>
    jobModel.find({ batchId: new Types.ObjectId(batchId) });

  const post = (payload: unknown, apiKey?: string) =>
    app.inject({
      method: 'POST',
      url: '/notifications/bulk-direct',
      headers: apiKey ? { 'x-api-key': apiKey } : {},
      payload: payload as Record<string, unknown>,
    });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    // Same request pipeline production runs, validation included.
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const apiKeys = app.get(ApiKeyService);
    bulkKey = (await apiKeys.generate('e2e-push-bulk', ['bulk'])).rawKey;
    sendOnlyKey = (await apiKeys.generate('e2e-push-send-only', ['send'])).rawKey;

    jobModel = app.get<Model<Job>>(getModelToken(Job.name));
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('creates one batch with a push job per device token', async () => {
    const response = await post(
      {
        channel: 'push',
        items: TOKENS.map((to, i) => ({
          to,
          title: `Recordatorio ${i + 1}`,
          message: 'Tu rutina te espera',
          data: { url: '/routine/today' },
        })),
      },
      bulkKey,
    );

    expect(response.statusCode).toBe(202);

    const body = JSON.parse(response.payload);
    expect(body.total).toBe(3);
    expect(body.batchId).toBeDefined();

    const jobs = await jobsOfBatch(body.batchId);

    expect(jobs).toHaveLength(3);
    expect(jobs.every((job) => job.channel === 'push')).toBe(true);
    expect(jobs.map((job) => job.to).sort()).toEqual([...TOKENS].sort());
    expect(jobs[0].data).toEqual({ url: '/routine/today' });
  });

  it('accepts the shared-message shape with a title', async () => {
    const response = await post(
      {
        channel: 'push',
        to: [TOKENS[0]],
        title: 'Hoy toca pierna',
        message: 'Tu rutina te espera',
      },
      bulkKey,
    );

    expect(response.statusCode).toBe(202);

    const jobs = await jobsOfBatch(JSON.parse(response.payload).batchId);

    expect(jobs[0].title).toBe('Hoy toca pierna');
  });

  it('rejects a push body with no title', async () => {
    const response = await post(
      { channel: 'push', to: [TOKENS[0]], message: 'Sin titulo' },
      bulkKey,
    );

    expect(response.statusCode).toBe(400);
  });

  it('still rejects a device token when the channel is whatsapp', async () => {
    const response = await post({ to: [TOKENS[0]], message: 'Hola' }, bulkKey);

    expect(response.statusCode).toBe(400);
  });

  it('rejects an api key without the bulk scope', async () => {
    const response = await post(
      {
        channel: 'push',
        to: [TOKENS[0]],
        title: 'Hoy',
        message: 'Hola',
      },
      sendOnlyKey,
    );

    expect(response.statusCode).toBe(401);
  });

  it('rejects an unauthenticated request', async () => {
    const response = await post({
      channel: 'push',
      to: [TOKENS[0]],
      title: 'Hoy',
      message: 'Hola',
    });

    expect(response.statusCode).toBe(401);
  });
});
