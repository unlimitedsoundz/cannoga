import { NextResponse } from 'next/server';
import { createServerClient } from '@/utils/supabase/server';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';

// GET /api/payments/admin/verification-queue
// Returns all payments pending admin wire verification (tuition + housing)
export async function GET() {
    const supabase = await createServerClient();

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Admin/Finance guard
    const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();

    if (!profile || !['ADMIN', 'REGISTRAR', 'FINANCE_OFFICER'].includes(profile.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const adminClient = createServiceRoleClient();

    // 1. Tuition payments pending verification
    const { data: tuitionData, error: tuitionError } = await adminClient
        .from('tuition_payments')
        .select(`
            *,
            offer:admission_offers(
                id,
                tuition_fee,
                status,
                application:applications(
                    id,
                    application_number,
                    status,
                    personal_info,
                    course:Course(title, school:School(name)),
                    user:profiles(first_name, last_name, email)
                )
            )
        `)
        .in('status', ['pending_admin_verification', 'PENDING_VERIFICATION', 'PENDING', 'pending'])
        .order('created_at', { ascending: false });

    if (tuitionError) {
        console.error('[GET /api/payments/admin/verification-queue] tuition error:', tuitionError);
    }

    // 2. Housing payments pending verification (including completed-but-unsettled)
    const { data: housingData, error: housingError } = await adminClient
        .from('housing_payments')
        .select(`
            id,
            invoice_id,
            student_id,
            amount,
            currency,
            payment_method,
            transaction_reference,
            created_at,
            status,
            metadata,
            invoice:housing_invoices(id, status, paid_amount, total_amount),
            student:students(
                id,
                user:profiles(first_name, last_name, email),
                application:applications(
                    id,
                    application_number,
                    status,
                    personal_info,
                    course:Course(title, school:School(name))
                )
            )
        `)
        .in('status', ['pending', 'PENDING_VERIFICATION', 'PENDING', 'completed', 'COMPLETED'])
        .order('created_at', { ascending: false });

    if (housingError) {
        console.error('[GET /api/payments/admin/verification-queue] housing error:', housingError);
    }

    // Legacy rows: proofs submitted before submit-proof saved the bank ref on the payment row
    // (and rows where the PENDING_VERIFICATION constraint fallback left them as PENDING) can only be
    // recognised by the wire_proof_submitted notification that submit-proof inserted at the time.
    const pendingRefs = Array.from(new Set([
        ...(tuitionData || []).map((t: any) => t.transaction_reference),
        ...(housingData || []).map((h: any) => h.transaction_reference),
    ].filter(Boolean)));

    const legacyProofByRef = new Map<string, { student_bank_ref: string | null; created_at: string | null }>();
    if (pendingRefs.length > 0) {
        const { data: proofNotifs, error: notifError } = await adminClient
            .from('notifications')
            .select('metadata, created_at')
            .eq('type', 'wire_proof_submitted')
            .in('metadata->>tracking_ref', pendingRefs)
            .order('created_at', { ascending: false });

        if (notifError) {
            console.error('[GET /api/payments/admin/verification-queue] proof notification lookup error:', notifError);
        }
        for (const n of proofNotifs || []) {
            const ref = (n as any).metadata?.tracking_ref;
            if (ref && !legacyProofByRef.has(ref)) {
                legacyProofByRef.set(ref, {
                    student_bank_ref: (n as any).metadata?.student_bank_ref ?? null,
                    created_at: (n as any).created_at ?? null,
                });
            }
        }
    }

    // A row counts as "proof submitted" if submit-proof marked it, a bank ref exists, its status can only
    // be reached after proof, or a legacy proof notification exists. Everything else is "awaiting proof"
    // (checkout started, transfer details viewed) and is still returned so nothing silently disappears.
    const SUBMITTED_STATUSES = ['PENDING_VERIFICATION', 'pending_admin_verification', 'completed', 'COMPLETED'];
    const resolveProof = (status: string, meta: any, ref: string | null, createdAt: string) => {
        const legacy = ref ? legacyProofByRef.get(ref) : undefined;
        const bankRef: string | null = meta?.student_bank_ref || legacy?.student_bank_ref || null;
        const submitted = meta?.step === 'proof_submitted' || !!bankRef || !!legacy || SUBMITTED_STATUSES.includes(status);
        return {
            proof_status: submitted ? 'SUBMITTED' : 'AWAITING_PROOF',
            student_proof_ref: bankRef,
            proof_submitted_at: submitted ? (meta?.proof_submitted_at || legacy?.created_at || createdAt) : null,
        };
    };

    // Format tuition items
    const tuitionQueue = (tuitionData || []).map((item: any) => ({
        ...item,
        category: 'TUITION',
        application: item.offer?.application || null,
        wire_tracking_ref: item.fx_metadata?.wire_tracking_ref || item.transaction_reference,
        local_currency: item.currency || item.fx_metadata?.localCurrency,
        local_amount: item.fx_metadata?.localAmount || item.amount,
        exchange_rate_applied: item.fx_metadata?.rate || 1,
        country_code: item.country || item.fx_metadata?.country_code,
        ...resolveProof(item.status, item.fx_metadata, item.transaction_reference, item.created_at),
    }));

    // Format housing items — skip fully settled invoices
    const housingQueue = (housingData || [])
        .filter((h: any) => {
            const inv = h.invoice;
            const isPaid = inv &&
                Number(inv.paid_amount || 0) >= Number(inv.total_amount || 0) &&
                inv.status === 'PAID';
            return !isPaid;
        })
        .map((h: any) => ({
            id: h.id,
            category: 'HOUSING',
            invoice_type: 'HOUSING_DEPOSIT',
            amount: h.amount,
            currency: h.currency || 'CAD',
            status: h.status,
            transaction_reference: h.transaction_reference,
            created_at: h.created_at,
            wire_tracking_ref: h.transaction_reference,
            local_currency: h.currency || 'CAD',
            local_amount: h.amount,
            exchange_rate_applied: 1,
            country_code: null,
            ...resolveProof(h.status, h.metadata, h.transaction_reference, h.created_at),
            application: h.student?.application
                ? { ...h.student.application, user: h.student?.user }
                : {
                    id: h.student_id,
                    status: 'ACTIVE',
                    personal_info: {},
                    course: { title: 'Housing Reservation Deposit' },
                    user: h.student?.user || { first_name: 'Student', last_name: '', email: '' },
                },
            offer: null,
        }));

    const formattedQueue = [...tuitionQueue, ...housingQueue]
        .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const submittedCount = formattedQueue.filter((q: any) => q.proof_status === 'SUBMITTED').length;

    return NextResponse.json({
        queue: formattedQueue,
        count: formattedQueue.length,
        submittedCount,
        awaitingProofCount: formattedQueue.length - submittedCount,
    });
}
