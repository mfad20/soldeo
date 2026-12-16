import webpush from 'npm:web-push@3.6.7';
import { denoEnv, required } from '../_shared/env.ts';
import { getSql } from '../_shared/db.ts';
import { handler, type PushSender } from './handler.ts';

webpush.setVapidDetails(required(denoEnv, 'VAPID_SUBJECT'), required(denoEnv, 'VAPID_PUBLIC_KEY'),
  required(denoEnv, 'VAPID_PRIVATE_KEY'));

const send: PushSender = async (t, payload) => {
  try {
    const r = await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload,
      { TTL: 86_400 });
    return r.statusCode;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status) return status;
    throw err;
  }
};

Deno.serve((req) => handler(req, { env: denoEnv, sql: getSql(denoEnv), send }));
