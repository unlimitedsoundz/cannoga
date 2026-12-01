// Creates (or updates) the `students` record for an applicant whose tuition payment was approved.
// Shared by the wire verification route so wire approvals enroll students the same way as
// admin/finance verifyTuitionPayment. Not a server action: only call it from server code that has
// already checked the caller is finance staff.
import { createServiceRoleClient } from '@/utils/supabase/server-admin';
import { initializePalForStudent } from '@/utils/pal-status';
import { generateAndStoreLOA } from '@/utils/loa-pdf-generator';

export type PaymentKind = 'DEPOSIT' | 'TUITION' | 'OTHER';

/** Normalises invoice types such as "Tuition Deposit", "TUITION_DEPOSIT", "1ST_YEAR_TUITION". */
export function classifyInvoiceType(invoiceType: string | null | undefined): PaymentKind {
    const t = String(invoiceType || '').toUpperCase().replace(/[\s-]+/g, '_');
    if (t.includes('DEPOSIT')) return 'DEPOSIT';
    if (t.includes('TUITION')) return 'TUITION';
    return 'OTHER';
}

export interface ProvisionResult {
    studentRowId: string;
    studentNumber: string;
    created: boolean;
}

export async function provisionStudentRecord(
    applicationId: string,
    invoiceType: string | null | undefined
): Promise<ProvisionResult | null> {
    const supabase = createServiceRoleClient();
    const kind = classifyInvoiceType(invoiceType);
    const now = new Date().toISOString();

    const { data: application, error: appError } = await supabase
        .from('applications')
        .select('*, user:profiles!user_id(*), course:Course(*)')
        .eq('id', applicationId)
        .single();
    if (appError || !application) throw new Error('Application not found');

    const appUser = (application as any).user;
    if (!appUser?.id) throw new Error('Application has no linked user');

    const paymentFlags: Record<string, unknown> = { updated_at: now };
    if (kind === 'DEPOSIT') {
        paymentFlags.tuition_deposit_paid = true;
        paymentFlags.tuition_deposit_paid_at = now;
    } else if (kind === 'TUITION') {
        paymentFlags.full_tuition_paid = true;
        paymentFlags.full_tuition_paid_at = now;
    }

    // Existing record (later installments, re-approvals): only update the payment flags
    const { data: existing } = await supabase
        .from('students')
        .select('id, student_id')
        .or(`application_id.eq.${application.id},user_id.eq.${appUser.id}`)
        .limit(1)
        .maybeSingle();

    if (existing) {
        await supabase.from('students').update(paymentFlags).eq('id', existing.id);
        return { studentRowId: existing.id, studentNumber: existing.student_id, created: false };
    }

    // New record: student number + institutional email (same rules as verifyTuitionPayment)
    let studentNumber: string = appUser.student_id;
    if (!studentNumber) {
        studentNumber = `CC${Math.floor(1000000 + Math.random() * 8999999)}`;
    } else if (!studentNumber.startsWith('CC')) {
        studentNumber = studentNumber.replace(/^(SYK|KC|KU|HU)/, 'CC');
    }

    const first = String(appUser.first_name ?? 'student').trim();
    const last = String(appUser.last_name ?? 'heffring').trim();
    let institutionalEmail = `${first}.${last}@cannogacollege.ca`.toLowerCase().replace(/\s+/g, '');
    const { data: emailTaken } = await supabase
        .from('students')
        .select('id')
        .eq('institutional_email', institutionalEmail)
        .maybeSingle();
    if (emailTaken) {
        institutionalEmail = `${first}.${last}${Math.floor(Math.random() * 100)}@cannogacollege.ca`
            .toLowerCase()
            .replace(/\s+/g, '');
    }

    const currentYear = new Date().getFullYear();
    const { data: newStudent, error: studentError } = await supabase
        .from('students')
        .insert({
            user_id: appUser.id,
            student_id: studentNumber,
            application_id: application.id,
            program_id: application.course_id,
            institutional_email: institutionalEmail,
            personal_email: appUser.email,
            enrollment_status: 'ACTIVE',
            start_date: application.updated_at || now,
            expected_graduation_date: new Date(new Date().setFullYear(currentYear + 3)).toISOString(),
            ...paymentFlags,
        })
        .select('id')
        .single();
    if (studentError || !newStudent) throw studentError || new Error('Student record not created');

    try {
        await initializePalForStudent(newStudent.id);
    } catch (palErr) {
        console.error('[provisionStudentRecord] PAL init failed:', palErr);
    }
    try {
        await generateAndStoreLOA(applicationId, application as any);
    } catch (loaErr) {
        console.error('[provisionStudentRecord] LOA generation failed:', loaErr);
    }
    try {
        const { generateAutomaticTasksForStudent } = await import('@/utils/tasks');
        await generateAutomaticTasksForStudent(newStudent.id);
    } catch (taskErr) {
        console.error('[provisionStudentRecord] task generation deferred:', taskErr);
    }

    await supabase
        .from('profiles')
        .update({ role: 'STUDENT', student_id: studentNumber })
        .eq('id', appUser.id);

    return { studentRowId: newStudent.id, studentNumber, created: true };
}
