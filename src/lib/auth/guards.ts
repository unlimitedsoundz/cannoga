// Server-side authorization helpers for server actions and route handlers.
// NOTE: this file intentionally has no 'use server' directive, so none of these
// helpers are exposed as callable server actions.
import { timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import { createServerClient } from '@/utils/supabase/server';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';

/** Roles that belong to applicants/students rather than college staff. */
export const NON_STAFF_ROLES = ['STUDENT', 'APPLICANT'];

export class AuthError extends Error {
    status: 401 | 403;
    constructor(message: 'Unauthorized' | 'Forbidden', status: 401 | 403) {
        super(message);
        this.name = 'AuthError';
        this.status = status;
    }
}

export interface AuthContext {
    userId: string;
    email: string | null;
    role: string | null;
}

export function isStaffRole(role: string | null | undefined): boolean {
    return !!role && !NON_STAFF_ROLES.includes(role);
}

/** Returns the signed-in user and their profile role, or null when nobody is signed in. */
export async function getAuthContext(): Promise<AuthContext | null> {
    const supabase = await createServerClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return null;

    const admin = createServiceRoleClient();
    const { data: profile } = await admin
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();

    return { userId: user.id, email: user.email ?? null, role: (profile?.role as string) ?? null };
}

/** Any signed-in user. */
export async function requireUser(): Promise<AuthContext> {
    const ctx = await getAuthContext();
    if (!ctx) throw new AuthError('Unauthorized', 401);
    return ctx;
}

/**
 * Signed-in college staff. With `roles`, the user must hold one of those roles
 * (ADMIN is always allowed).
 */
export async function requireStaff(roles?: string[]): Promise<AuthContext> {
    const ctx = await requireUser();
    if (!isStaffRole(ctx.role)) throw new AuthError('Forbidden', 403);
    if (roles && roles.length > 0 && ctx.role !== 'ADMIN' && !roles.includes(ctx.role!)) {
        throw new AuthError('Forbidden', 403);
    }
    return ctx;
}

/** All ids that identify the user as a student: their auth id plus any students.id rows. */
export async function getOwnStudentIds(userId: string): Promise<Set<string>> {
    const admin = createServiceRoleClient();
    const { data } = await admin.from('students').select('id').eq('user_id', userId);
    return new Set<string>([userId, ...((data || []).map((s: { id: string }) => s.id))]);
}

/** Staff, or the student who owns `studentId` (a students.id or their auth user id). */
export async function requireStudentAccess(studentId: string | null | undefined): Promise<AuthContext> {
    const ctx = await requireUser();
    if (isStaffRole(ctx.role)) return ctx;
    if (!studentId) throw new AuthError('Forbidden', 403);
    const ids = await getOwnStudentIds(ctx.userId);
    if (!ids.has(studentId)) throw new AuthError('Forbidden', 403);
    return ctx;
}

/** For route handlers: returns a JSON error response when the guard fails, otherwise null. */
export function authErrorResponse(err: unknown): NextResponse | null {
    if (err instanceof AuthError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return null;
}

/** Route-handler convenience: `const denied = await staffOnly(); if (denied) return denied;` */
export async function staffOnly(roles?: string[]): Promise<NextResponse | null> {
    try {
        await requireStaff(roles);
        return null;
    } catch (err) {
        const res = authErrorResponse(err);
        if (res) return res;
        throw err;
    }
}

/**
 * Voice-agent (Vapi) tool webhooks. When VAPI_WEBHOOK_SECRET is set, the request must carry
 * the same value in the `x-vapi-secret` header (Vapi sends the tool/server "Secret Token" there),
 * or come from a signed-in staff user (the SIS voice-agent test page).
 * When it is not set, requests are allowed but a warning is logged, so the live agent keeps working
 * until the secret is configured.
 */
export async function voiceWebhookDenied(request: Request): Promise<NextResponse | null> {
    const secret = process.env.VAPI_WEBHOOK_SECRET;
    if (!secret) {
        console.warn('[voice] VAPI_WEBHOOK_SECRET is not set; voice tool webhooks are unauthenticated');
        return null;
    }
    const provided = request.headers.get('x-vapi-secret') || '';
    const a = Buffer.from(provided);
    const b = Buffer.from(secret);
    if (a.length === b.length && timingSafeEqual(a, b)) return null;

    // Staff testing from the SIS voice-agent test page
    const ctx = await getAuthContext().catch(() => null);
    if (ctx && isStaffRole(ctx.role)) return null;

    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
