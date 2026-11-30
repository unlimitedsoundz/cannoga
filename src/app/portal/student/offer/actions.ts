'use server';

import { createServerClient } from '@/utils/supabase/server';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';
import { generateAndStoreLOA } from '@/utils/loa-pdf-generator';

export async function respondToOffer(admissionId: string, decision: 'ACCEPTED' | 'REJECTED') {
    const supabase = await createServerClient();

    // 1. Get current user
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Unauthorized');

    // 2. Fetch the admission record to verify ownership and current status
    const { data: admission, error: fetchError } = await supabase
        .from('admissions')
        .select('id, user_id, offer_status')
        .eq('id', admissionId)
        .eq('user_id', user.id)
        .single();

    if (fetchError || !admission) throw new Error('Offer not found');

    // 3. Prevent multiple responses
    if (admission.offer_status !== 'PENDING') {
        throw new Error('You have already submitted a response to this offer.');
    }

    // 4. Update the record
    const updateData: any = {
        offer_status: decision
    };

    if (decision === 'ACCEPTED') {
        updateData.accepted_at = new Date().toISOString();
    }

    const { error: updateError } = await supabase
        .from('admissions')
        .update(updateData)
        .eq('id', admissionId);

    if (updateError) {
        console.error('Error updating offer response:', updateError);
        throw new Error(`Failed to save your decision: ${updateError.message}`);
    }

    // 5. Trigger next steps / notifications
    if (decision === 'ACCEPTED') {
        await supabase
            .from('applications')
            .update({ status: 'OFFER_ACCEPTED' })
            .eq('user_id', user.id)
            .eq('status', 'ADMITTED');

        try {
            const { data: acceptedApp } = await supabase
                .from('applications')
                .select(`
                    id, application_number, user_id, course_id, status, personal_info, contact_details, submitted_at, created_at, updated_at,
                    course:Course(id, slug, title, degreeLevel, duration, credits, school:School(id, name, slug)),
                    user:profiles(id, first_name, middle_name, last_name, email, phone_number, date_of_birth, address, city, zipcode, country_of_residence, citizenship, student_id),
                    offer:admission_offers(id, application_id, offer_type, tuition_fee, status, payment_deadline, document_url, created_at)
                `)
                .eq('user_id', user.id)
                .eq('status', 'OFFER_ACCEPTED')
                .single();

            if (acceptedApp) {
                const loaRes = await generateAndStoreLOA(acceptedApp.id, acceptedApp);
                try {
                    await supabase.functions.invoke('send-notification', {
                        body: {
                            applicationId: acceptedApp.id,
                            type: 'OFFER_ACCEPTED',
                            documentUrl: loaRes?.url
                        }
                    });
                } catch (notifyErr) {
                    console.error('Failed to trigger OFFER_ACCEPTED notification in respondToOffer:', notifyErr);
                }
            }
        } catch (loaError) {
            console.error('Failed to generate LOA on offer response:', loaError);
        }
    } else {
        await supabase
            .from('applications')
            .update({ status: 'OFFER_DECLINED' })
            .eq('user_id', user.id)
            .eq('status', 'ADMITTED');
    }

    return { success: true };
}

export async function acceptApplicationOffer(applicationId: string, userId?: string) {
    const client = await createServerClient();
    const supabase = createServiceRoleClient();

    // Always act as the signed-in user; a client-supplied userId is only accepted if it matches
    const { data: { user } } = await client.auth.getUser();
    if (!user) throw new Error('Unauthorized');
    if (userId && userId !== user.id) throw new Error('Unauthorized');
    const currentUserId = user.id;

    // 2. Verify Application Ownership
    const { data: application, error: fetchError } = await supabase
        .from('applications')
        .select('id, user_id, status')
        .eq('id', applicationId)
        .eq('user_id', currentUserId)
        .single();

    if (fetchError || !application) throw new Error('Application not found');

    if (application.status !== 'ADMITTED') {
        if (application.status === 'OFFER_ACCEPTED' || application.status === 'ENROLLED' || application.status === 'DOCS_REQUIRED') {
            return { success: true };
        }
        throw new Error('This application is not in a state to accept an offer.');
    }

    // 3. Update Admission Offer Status
    const { error: offerError, count: offerCount } = await supabase
        .from('admission_offers')
        .update({
            status: 'ACCEPTED',
            accepted_at: new Date().toISOString()
        })
        .eq('application_id', applicationId)
        .select('id');

    if (offerError) {
        console.error('Failed to update offer status:', offerError);
        throw new Error('Failed to update offer status');
    }

    // If no offer was updated, create one
    if (!offerCount || offerCount === 0) {
        const { data: appData } = await supabase
            .from('applications')
            .select('course_id, personal_info, Course:course_id(degreeLevel, school:schoolId(slug))')
            .eq('id', applicationId)
            .single();

        const courseData = (appData as any)?.Course;
        const degreeLevel = courseData?.degreeLevel || 'DIPLOMA';
        const schoolSlug = courseData?.school?.slug || 'technology';

        const { getTuitionFee, mapSchoolToTuitionField, getProgramYears } = await import('@/utils/tuition');
        const tuitionField = mapSchoolToTuitionField(schoolSlug);
        const personal = (appData as any)?.personal_info || {};
        const studentType = personal.studentType;
        const isDomestic = studentType === 'domestic';
        const annualFee = await getTuitionFee(degreeLevel, tuitionField, isDomestic);

        const duration = (appData as any)?.Course?.duration || '2 years';
        const years = getProgramYears(duration, degreeLevel as any);
        const totalFee = annualFee * years;

        const deadline = new Date();
        deadline.setDate(deadline.getDate() + 14);

        const { error: createOfferError } = await supabase
            .from('admission_offers')
            .insert({
                application_id: applicationId,
                tuition_fee: totalFee,
                payment_deadline: deadline.toISOString(),
                offer_type: 'FULL_TUITION',
                status: 'ACCEPTED',
                accepted_at: new Date().toISOString()
            });

        if (createOfferError) {
            console.error('Failed to create offer:', createOfferError);
            throw new Error('Failed to create offer');
        }
    }

    // 4. Update Application Status to OFFER_ACCEPTED
    const { error: appError } = await supabase
        .from('applications')
        .update({
            status: 'OFFER_ACCEPTED',
            updated_at: new Date().toISOString()
        })
        .eq('id', applicationId);

    if (appError) {
        console.error('Failed to update application status:', appError);
        throw new Error('Failed to update application status');
    }

    // Generate and store LOA PDF in document_records
    let resolvedCourseTitle: string | undefined;
    try {
        const { data: application, error: appFetchError } = await supabase
            .from('applications')
            .select(`
                id, application_number, user_id, course_id, status, personal_info, contact_details, submitted_at, created_at, updated_at,
                course:Course(id, slug, title, degreeLevel, duration, credits, school:School(id, name, slug)),
                user:profiles(id, first_name, middle_name, last_name, email, phone_number, date_of_birth, address, city, zipcode, country_of_residence, citizenship, student_id),
                offer:admission_offers(id, application_id, offer_type, tuition_fee, status, payment_deadline, document_url, created_at)
            `)
            .eq('id', applicationId)
            .single();

        if (!appFetchError && application) {
            resolvedCourseTitle = (application.course as any)?.title;
            const loaRes = await generateAndStoreLOA(applicationId, application);
            try {
                await supabase.functions.invoke('send-notification', {
                    body: {
                        applicationId: applicationId,
                        type: 'OFFER_ACCEPTED',
                        documentUrl: loaRes?.url
                    }
                });
            } catch (notifyErr) {
                console.error('Failed to trigger OFFER_ACCEPTED notification in acceptApplicationOffer:', notifyErr);
            }
        }
    } catch (loaError) {
        console.error('Failed to generate LOA on offer acceptance:', loaError);
    }

    // 5. Try updating legacy admissions table
    try {
        if (resolvedCourseTitle) {
            await supabase
                .from('admissions')
                .update({
                    offer_status: 'ACCEPTED',
                    accepted_at: new Date().toISOString()
                })
                .eq('user_id', currentUserId)
                .eq('program', resolvedCourseTitle);
        }
    } catch (err) {
        console.warn('Legacy admission update failed silently', err);
    }

    return { success: true };
}
