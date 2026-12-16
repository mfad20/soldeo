import { type Env, HttpError } from '../_shared/env.ts';
import { corsHeaders, errorResponse, json, readJson } from '../_shared/http.ts';
import type { Sql } from '../_shared/db.ts';
import type { GetUserId } from '../_shared/auth.ts';

export interface Ctx { env: Env; sql: Sql; getUserId: GetUserId; deleteAuthUser: (id: string) => Promise<void> }

/**
 * Suppression du compte de l'utilisateur connecté : données privées effacées, lignes de groupe
 * anonymisées (les soldes des autres restent justes), puis suppression dans Supabase Auth.
 * Rejouable : si la seconde étape échoue, un nouvel appel la termine.
 */
export async function handler(req: Request, ctx: Ctx): Promise<Response> {
  const cors = corsHeaders(ctx.env, req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'SOLDEO_METHOD_NOT_ALLOWED');
    const userId = await ctx.getUserId(req);
    const body = await readJson<{ confirm?: unknown }>(req);
    if (body.confirm !== 'SUPPRIMER') throw new HttpError(400, 'SOLDEO_INVALID_INPUT');
    const [r] = await ctx.sql`select app_private.delete_account(${userId}::uuid) as r`;
    await ctx.deleteAuthUser(userId);
    return json({ deleted: true, ...(r!.r as object) }, 200, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
