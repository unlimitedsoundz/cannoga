import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/utils/supabase/server';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';

// POST /api/payments/submit-proof
// Student submits their bank session ID / teller reference after sending funds
export async function POST(request: NextRequest) {
    const supabase = await createServerClient();

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { paymentId, trackingRef, bankRef, proofUrl } = body;

    if ((!paymentId && !trackingRef) || !bankRef?.trim()) {
        return NextResponse.json({ error: 'paymentId or trackingRef and bankRef are required' }, { status: 400 });
    }

    const adminSupabase = createServiceRoleClient();

    // UUID regex check
    const isUUID = paymentId ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paymentId) : false;

    // 1. Check tuition_payments first by id (if UUID) or tracking ref
    let payment: any = null;
    let isHousingTable = false;

    if (isUUID) {
        const { data: tuitionPayment } = await adminSupabase
            .from('tuition_payments')
            .select('id, status, offer_id, student_id, transaction_reference, amount, country, currency, fx_metadata, offer:admission_offers(application_id, application:applications(user_id))')
            .eq('id', paymentId)
            .maybeSingle();
        if (tuitionPayment) payment = tuitionPayment;
    }

    const lookupRef = trackingRef || paymentId;

    if (!payment && lookupRef) {
        const { data: tuitionByRef } = await adminSupabase
            .from('tuition_payments')
            .select('id, status, offer_id, student_id, transaction_reference, amount, country, currency, fx_metadata, offer:admission_offers(application_id, application:applications(user_id))')
            .eq('transaction_reference', lookupRef)
            .maybeSingle();
        if (tuitionByRef) payment = tuitionByRef;
    }

    if (!payment && isUUID) {
        // 2. Check housing_payments table by id
        const { data: housingPayment } = await adminSupabase
            .from('housing_payments')
            .select('id, status, student_id, transaction_reference, amount, currency, metadata')
            .eq('id', paymentId)
            .maybeSingle();

        if (housingPayment) {
            payment = housingPayment;
            isHousingTable = true;
        }
    }

    if (!payment && lookupRef) {
        // Check housing_payments table by transaction_reference
        const { data: housingByRef } = await adminSupabase
            .from('housing_payments')
            .select('id, status, student_id, transaction_reference, amount, currency, metadata')
            .eq('transaction_reference', lookupRef)
            .maybeSingle();

        if (housingByRef) {
            payment = housingByRef;
            isHousingTable = true;
        }
    }

    if (!payment) {
        return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
    }

    // Ownership: the payment must belong to the signed-in student, either through their
    // students row / auth user id, or through the application behind the admission offer.
    const { data: studentRows } = await adminSupabase
        .from('students')
        .select('id')
        .eq('user_id', user.id);
    const ownIds = new Set<string>([user.id, ...((studentRows || []).map((s: any) => s.id))]);
    const offerOwnerId = (payment as any)?.offer?.application?.user_id;
    const ownsPayment = (payment.student_id && ownIds.has(payment.student_id)) || offerOwnerId === user.id;
    if (!ownsPayment) {
        // Same response as a missing payment so references can't be probed
        return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
    }

    // Settled payments must never be reopened by a student
    const settledStatuses = ['COMPLETED', 'completed', 'verified', 'REFUNDED', 'refunded'];
    if (settledStatuses.includes(payment.status)) {
        return NextResponse.json({ error: 'This payment has already been settled' }, { status: 409 });
    }

    // Allow proof submission to progress the payment record into the pending verification queue
    const allowedStatuses = ['PENDING', 'pending', 'pending_proof', 'PENDING_VERIFICATION', 'INITIATED', 'PROCESSING'];
    if (!allowedStatuses.includes(payment.status)) {
        // If payment was previously FAILED (rejected) or in another unsettled state, reset to pending
        // so the new proof is captured and queued for finance team verification.
        const targetTable = isHousingTable ? 'housing_payments' : 'tuition_payments';
        const { error: resetErr } = await adminSupabase
            .from(targetTable)
            .update({ status: isHousingTable ? 'pending' : 'PENDING' })
            .eq('id', payment.id);
        if (!resetErr) {
            payment.status = isHousingTable ? 'pending' : 'PENDING';
        }
    }

    const resolvedAppId = (payment as any)?.offer?.application_id;

    // Update payment status (try PENDING_VERIFICATION first, fallback to PENDING if check constraint is strict)
    let updated = null;
    const targetTable = isHousingTable ? 'housing_payments' : 'tuition_payments';

    // Persist the student's bank reference (e.g. NIP session ID) on the payment row itself,
    // and mark the step so the verification queue can tell submitted proofs from abandoned checkouts.
    const proofFields = {
        student_bank_ref: String(bankRef).trim(),
        proof_url: proofUrl ?? null,
        proof_submitted_at: new Date().toISOString(),
        step: 'proof_submitted',
    };
    const metadataPatch = isHousingTable
        ? { metadata: { ...(payment.metadata || {}), ...proofFields } }
        : { fx_metadata: { ...(payment.fx_metadata || {}), ...proofFields } };

    const { data: updatedRecord, error: updateError } = await adminSupabase
        .from(targetTable)
        .update({
            status: isHousingTable ? 'pending' : 'PENDING_VERIFICATION',
            ...metadataPatch,
        })
        .eq('id', payment.id)
        .select()
        .maybeSingle();

    if (updateError) {
        console.warn('[submit-proof] PENDING_VERIFICATION update failed, falling back to PENDING:', updateError);
        const { data: fallbackRecord, error: fallbackError } = await adminSupabase
            .from(targetTable)
            .update({
                status: isHousingTable ? 'pending' : 'PENDING',
                ...metadataPatch,
            })
            .eq('id', payment.id)
            .select()
            .maybeSingle();
        if (fallbackError) {
            return NextResponse.json({ error: fallbackError.message }, { status: 500 });
        }
        updated = fallbackRecord;
    } else {
        updated = updatedRecord;
    }

    // Also update application status to PAYMENT_SUBMITTED
    if (resolvedAppId) {
        await adminSupabase
            .from('applications')
            .update({ status: 'PAYMENT_SUBMITTED' })
            .eq('id', resolvedAppId)
            .neq('status', 'ENROLLED'); // later installments must not un-enroll the student
    }

    // Notify finance staff (insert notification + send email alert)
    try {
        await adminSupabase.from('notifications').insert({
            user_id: null,
            type: 'wire_proof_submitted',
            title: 'Wire Proof Submitted',
            message: `A student has submitted wire transfer proof for payment reference ${updated.transaction_reference || bankRef}. Please verify in the Finance Queue.`,
            metadata: {
                payment_id: paymentId,
                tracking_ref: updated.transaction_reference,
                student_bank_ref: bankRef,
                proof_url: proofUrl ?? null,
                country: updated.country,
                currency: updated.currency,
                amount: updated.amount,
            },
            is_read: false,
        });
    } catch (notifErr) {
        console.error('[submit-proof] notification insert error:', notifErr);
    }

    // Dispatch Admin Email Alert
    try {
        const { triggerNotification } = await import('@/lib/email');
        await triggerNotification({
            type: 'ADMIN_PAYMENT_SUBMITTED',
            additionalData: {
                adminEmail: 'unlymitedsoundz@gmail.com',
                paymentId: updated.id,
                trackingRef: updated.transaction_reference,
                studentBankRef: bankRef,
                amount: updated.amount,
                currency: updated.currency || 'CAD',
                country: updated.country,
                invoiceType: isHousingTable ? 'HOUSING_DEPOSIT' : (payment.invoice_type || 'TUITION_DEPOSIT'),
                studentEmail: user.email,
                link: `${process.env.NEXT_PUBLIC_APP_URL || 'https://cannogacollege.ca'}/sis/admin/finance/verification-queue`
            }
        });
    } catch (emailErr) {
        console.warn('[submit-proof] admin email alert dispatch warning:', emailErr);
    }

    return NextResponse.json({
        success: true,
        status: updated.status,
        trackingRef: updated.transaction_reference,
    });
}
