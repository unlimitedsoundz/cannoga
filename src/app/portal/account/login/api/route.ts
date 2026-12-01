import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';

export async function POST(request: NextRequest) {
    const contentType = request.headers.get('content-type') || '';
    let identifier = '';
    let password = '';

    try {
        if (contentType.includes('application/json')) {
            const body = await request.json() as Record<string, unknown>;
            identifier = typeof body.identifier === 'string' ? body.identifier : typeof body.email === 'string' ? body.email : '';
            password = typeof body.password === 'string' ? body.password : '';
        } else if (contentType.includes('application/x-www-form-urlencoded')) {
            const body = new URLSearchParams(await request.text());
            identifier = body.get('identifier') || body.get('email') || '';
            password = body.get('password') || '';
        } else {
            const body = await request.formData();
            identifier = String(body.get('identifier') || body.get('email') || '');
            password = String(body.get('password') || '');
        }
    } catch {
        return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 });
    }

    // supabaseResponse is mutated by setAll() during signInWithPassword to hold auth cookies.
    // We must NOT discard it — copy its cookies to every response we return.
    let supabaseResponse = NextResponse.next({ request });

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll();
                },
                setAll(cookiesToSet) {
                    // Write to request so subsequent reads within this handler see the cookies
                    cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
                    // Re-create supabaseResponse so cookies.set picks up the new request state
                    supabaseResponse = NextResponse.next({ request });
                    // Set with FULL options (httpOnly, secure, sameSite, maxAge, path, etc.)
                    cookiesToSet.forEach(({ name, value, options }) =>
                        supabaseResponse.cookies.set(name, value, options)
                    );
                },
            },
        }
    );

    // Helper: copy all auth cookies (with full options) from supabaseResponse to any response
    const withAuthCookies = (response: NextResponse) => {
        supabaseResponse.cookies.getAll().forEach((cookie) => {
            response.cookies.set(cookie);
        });
        return response;
    };

    let email = identifier?.trim() ?? '';

    if (!email) {
        return withAuthCookies(NextResponse.json({ error: 'Email or identifier is required.' }, { status: 400 }));
    }

    if (!email.includes('@')) {
        const serviceClient = createServiceRoleClient();
        const { data: student } = await serviceClient
            .from('students')
            .select('user_id')
            .eq('student_id', identifier.trim().toUpperCase())
            .maybeSingle();

        if (!student?.user_id) {
            return withAuthCookies(NextResponse.json({ error: 'Student ID not found. Please check and try again.' }, { status: 401 }));
        }

        const { data: authUser } = await serviceClient.auth.admin.getUserById(student.user_id);
        if (!authUser?.user?.email) {
            return withAuthCookies(NextResponse.json({ error: 'Unable to retrieve account email. Please contact support.' }, { status: 401 }));
        }

        email = authUser.user.email;
    }

    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.toLowerCase().trim(),
        password: password,
    });

    if (authError) {
        return withAuthCookies(NextResponse.json({ error: authError.message }, { status: 401 }));
    }

    if (!authData.user) {
        return withAuthCookies(NextResponse.json({ error: 'login_failed' }, { status: 401 }));
    }

    const serviceClient = createServiceRoleClient();

    const { data: profile } = await serviceClient
        .from('profiles')
        .select('role, portal_access_disabled, sis_access_disabled')
        .eq('id', authData.user.id)
        .single();

    const { data: enrollment } = await serviceClient
        .from('students')
        .select('enrollment_status, tuition_deposit_paid, portal_access_disabled, sis_access_disabled')
        .eq('user_id', authData.user.id)
        .maybeSingle();

    const portalDisabled = !!(profile?.portal_access_disabled || enrollment?.portal_access_disabled);
    const sisDisabled = !!(profile?.sis_access_disabled || enrollment?.sis_access_disabled);

    if (portalDisabled && sisDisabled) {
        await supabase.auth.signOut();
        return NextResponse.json({ error: 'Access disabled: Your account access to both the portal and SIS has been restricted.' }, { status: 403 });
    }

    if (profile?.role === 'ADMIN') {
        return withAuthCookies(
            NextResponse.json({ success: true, redirect: '/sis/admin' }, { headers: { 'x-auth-success': 'true' } })
        );
    }

    const sisReady =
        !sisDisabled &&
        ['CONFIRMED', 'ACTIVE', 'ENROLLED'].includes(enrollment?.enrollment_status || '');

    if (sisReady) {
        if (profile?.role !== 'STUDENT') {
            await serviceClient.from('profiles').update({ role: 'STUDENT' }).eq('id', authData.user.id);
        }
        return withAuthCookies(NextResponse.json({ success: true, redirect: '/sis/' }));
    }

    if (portalDisabled) {
        await supabase.auth.signOut();
        return NextResponse.json({ error: 'Access disabled: Your student portal access has been disabled by the administration.' }, { status: 403 });
    }

    return withAuthCookies(NextResponse.json({ success: true, redirect: '/portal/dashboard' }));
}
