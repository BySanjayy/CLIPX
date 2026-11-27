import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES } from './modules/files/routes';
import { setupApi, type ApiHarness } from './test-helpers';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
let h: ApiHarness;

beforeAll(async () => {
  process.env.CLIPX_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'clipx-uploads-'));
  h = await setupApi();
}, 180_000);
afterAll(async () => h?.close());

describe('uploads (D-025)', () => {
  it('are disabled until UPLOADS_ENABLED and the uploads.enabled flag are both on', async () => {
    const c = await h.registerVerifiedUser('up1@example.com');
    const res = await c.post('/api/v1/files?purpose=campaign_asset', {});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
  });

  it('stay pending without a scanner and are never served while pending', async () => {
    h.rebuild({ UPLOADS_ENABLED: 'true' });
    await h.setFlag('uploads.enabled', true);
    const c = await h.registerVerifiedUser('up2@example.com');
    const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    const res = await c.agent
      .post('/api/v1/files?purpose=campaign_asset')
      .set('X-CSRF-Token', csrf)
      .set('Content-Type', 'image/png')
      .set('X-Filename', encodeURIComponent('../logo<1>.png'))
      .send(PNG)
      .expect(201);
    expect(res.body.data).toMatchObject({
      scanStatus: 'pending',
      name: 'logo1.png',
      contentType: 'image/png',
    });
    const content = await c.get(`/api/v1/files/${res.body.data.id}/content`).expect(422);
    expect(content.body.error.code).toBe('UPLOAD_REJECTED');
    // Another user cannot even see that the file exists.
    const other = await h.registerVerifiedUser('up3@example.com');
    await other.get(`/api/v1/files/${res.body.data.id}`).expect(404);
  });

  it('rejects files whose bytes do not match an allowed type', async () => {
    const c = await h.registerVerifiedUser('up4@example.com');
    const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    for (const [type, body] of [
      ['image/png', Buffer.from('<script>alert(1)</script>')],
      ['application/pdf', PNG],
      ['text/html', Buffer.from('<html></html>')],
    ] as const) {
      const r = await c.agent
        .post('/api/v1/files?purpose=campaign_asset')
        .set('X-CSRF-Token', csrf)
        .set('Content-Type', type)
        .send(body);
      expect(r.status, type).toBe(422);
    }
  });

  it('serves only clean files (dev auto-clean stub, labelled)', async () => {
    h.rebuild({ UPLOADS_DEV_SCAN_AUTOCLEAN: 'true' });
    const c = await h.registerVerifiedUser('up5@example.com');
    const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    const res = await c.agent
      .post('/api/v1/files?purpose=campaign_asset')
      .set('X-CSRF-Token', csrf)
      .set('Content-Type', 'image/png')
      .send(PNG)
      .expect(201);
    expect(res.body.data.scanStatus).toBe('clean');
    const f = await h.db.file.findUniqueOrThrow({ where: { id: res.body.data.id } });
    expect(f.scanDetail).toMatch(/DEV STUB/);
    const content = await c.get(`/api/v1/files/${res.body.data.id}/content`).expect(200);
    expect(content.headers['content-disposition']).toMatch(/^attachment/);
    expect(content.headers['cache-control']).toBe('private, no-store');
  });

  it('enforce the 10 MB size limit (criterion 27): 10 MB + 1 byte is rejected, nothing stored', async () => {
    const email = 'up6@example.com';
    const c = await h.registerVerifiedUser(email);
    const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    const png = (size: number) => {
      const b = Buffer.alloc(size);
      PNG.copy(b);
      return b;
    };
    const upload = (body: Buffer) =>
      c.agent
        .post('/api/v1/files?purpose=campaign_asset')
        .set('X-CSRF-Token', csrf)
        .set('Content-Type', 'image/png')
        .send(body);

    const tooLarge = await upload(png(MAX_UPLOAD_BYTES + 1));
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe('VALIDATION_FAILED');
    const owner = await h.userId(email);
    expect(await h.db.file.count({ where: { ownerUserId: owner } })).toBe(0);
    expect(
      await h.db.auditLog.count({ where: { action: 'file.uploaded', actorUserId: owner } }),
    ).toBe(0);

    // Exactly at the limit is still accepted.
    const atLimit = await upload(png(MAX_UPLOAD_BYTES)).expect(201);
    expect(atLimit.body.data.sizeBytes).toBe(MAX_UPLOAD_BYTES);
    expect(await h.db.file.count({ where: { ownerUserId: owner } })).toBe(1);
  });
});
