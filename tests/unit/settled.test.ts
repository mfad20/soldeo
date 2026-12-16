import { describe, expect, it } from 'vitest';
import { settled } from '@/lib/settled';

describe('settled', () => {
  it('rend la valeur en cas de succès', async () => {
    expect(await settled(Promise.resolve(42))).toEqual({ ok: true, value: 42 });
  });
  it('absorbe le rejet', async () => {
    expect(await settled(Promise.reject(new Error('SOLDEO_PLAN_LIMIT_GROUPS')))).toEqual({ ok: false });
  });
});
