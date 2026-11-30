import { createServiceRoleClient } from '@/utils/supabase/server-admin';

export interface StudentLookupParams {
  query?: string;
  student_id?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  application_number?: string;
  record_type?: 'all' | 'student' | 'applicant';
  limit?: number;
}

export interface StudentLookupResultItem {
  record_type: 'ENROLLED_STUDENT' | 'APPLICANT' | 'PROSPECTIVE_APPLICANT';
  student_id: string;
  application_number?: string;
  full_name: string;
  first_name: string;
  last_name: string;
  middle_name?: string;
  email: string;
  phone_number?: string;
  country_of_residence?: string;
  status: string;
  admission: {
    is_admitted: boolean;
    intake?: string | null;
    offer_status?: string | null;
    offer_type?: string | null;
    offer_accepted_at?: string | null;
    letter_of_acceptance_issued: boolean;
    invoice_issued: boolean;
    submitted_at?: string | null;
    requested_documents?: string[] | string | null;
    document_request_note?: string | null;
  };
  program: {
    title: string;
    degree_level?: string;
    school_name?: string;
    duration?: string;
    credits?: string;
  };
  tuition: {
    currency: string;
    tuition_fee: number;
    tuition_deposit_paid: boolean;
    tuition_deposit_paid_at?: string | null;
    full_tuition_paid: boolean;
    full_tuition_paid_at?: string | null;
    total_invoiced: number;
    total_paid: number;
    pending_payment_amount: number;
    outstanding_balance: number;
    payment_deadline?: string | null;
    offer_status?: string | null;
    offer_type?: string | null;
  };
  journey?: {
    current_stage?: string;
    pal_status?: string;
    study_permit_status?: string;
    start_date?: string;
  };
  invoices: Array<{
    invoice_number: string;
    description: string;
    amount: number;
    paid: number;
    balance: number;
    status: string;
    due_date?: string;
  }>;
  recent_payments: Array<{
    amount: number;
    status: string;
    payment_method?: string;
    transaction_reference?: string;
    created_at?: string;
  }>;
  voice_summary: string;
}

export interface StudentLookupResponse {
  success: boolean;
  count: number;
  message: string;
  voice_summary: string;
  students: StudentLookupResultItem[];
  error?: string;
}

const ADMITTED_STATUSES = new Set([
  'ADMITTED',
  'OFFER_ACCEPTED',
  'PAYMENT_SUBMITTED',
  'ENROLLED',
  'ACTIVE',
]);

const NON_APPLICANT_ROLES = new Set([
  'ADMIN',
  'SUPER_ADMIN',
  'STAFF',
  'FACULTY',
  'INSTRUCTOR',
  'TEACHER',
]);

function normalizeText(value: string | null | undefined): string {
  return (value || '').replace(/\s+/g, ' ').trim();
}

function normalizeLower(value: string | null | undefined): string {
  return normalizeText(value).toLowerCase();
}

function digitsOnlyOf(value: string | null | undefined): string {
  return (value || '').replace(/\D/g, '');
}

function formatCAD(amount: number | null | undefined, currency = 'CAD'): string {
  const num = Number(amount || 0);
  return `$${num.toLocaleString('en-CA', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;
}

function formatDateForSpeech(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  } catch {
    return dateStr;
  }
}

/**
 * Paginate through Supabase PostgREST (1000-row default page cap) so no newer
 * applicants or profiles are ever truncated out of search results.
 */
async function fetchAllRows<T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  maxRows = 5000,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await buildQuery(offset, offset + pageSize - 1);
    if (error) {
      console.error('Supabase fetchAllRows error:', error.message || error);
      break;
    }
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

/**
 * Score how well a candidate record matches the supplied search parameters.
 * Returns 0 if not a match; higher scores indicate stronger matches.
 */
function scoreCandidate(
  params: {
    rawQuery: string;
    studentId: string;
    appNumber: string;
    name: string;
    email: string;
    phone: string;
  },
  candidate: {
    studentIds: Array<string | null | undefined>;
    appNumbers: Array<string | null | undefined>;
    firstName?: string | null;
    middleName?: string | null;
    lastName?: string | null;
    emails: Array<string | null | undefined>;
    phones: Array<string | null | undefined>;
    programTitle?: string | null;
    schoolName?: string | null;
  }
): number {
  const first = normalizeLower(candidate.firstName);
  const middle = normalizeLower(candidate.middleName);
  const last = normalizeLower(candidate.lastName);
  const fullName = [first, last].filter(Boolean).join(' ');
  const fullNameWithMiddle = [first, middle, last].filter(Boolean).join(' ');
  const reversedName = [last, first].filter(Boolean).join(' ');
  const nameTokens = [first, middle, last]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean);

  const ids = [...candidate.studentIds, ...candidate.appNumbers]
    .map(normalizeLower)
    .filter(Boolean);
  const idDigits = ids.map(digitsOnlyOf).filter(d => d.length >= 4);
  const emails = candidate.emails.map(normalizeLower).filter(Boolean);
  const phones = candidate.phones.map(digitsOnlyOf).filter(p => p.length >= 4);
  const program = normalizeLower(candidate.programTitle);
  const school = normalizeLower(candidate.schoolName);

  const hasAnyParam = Boolean(
    params.rawQuery || params.studentId || params.appNumber || params.name || params.email || params.phone
  );
  if (!hasAnyParam) return 1;

  const scoreSingleTerm = (term: string, kind: 'any' | 'id' | 'name' | 'email' | 'phone'): number => {
    const t = normalizeLower(term);
    if (!t) return 0;
    const tDigits = digitsOnlyOf(t);

    // 1. Exact ID / application number match
    if (kind === 'any' || kind === 'id') {
      if (ids.some(id => id === t)) return 100;
      if (tDigits.length >= 5 && idDigits.some(d => d === tDigits)) return 98;
      if (t.length >= 4 && ids.some(id => id.includes(t))) return 80;
      if (tDigits.length >= 5 && idDigits.some(d => d.includes(tDigits))) return 78;
    }

    // 2. Exact / partial email match
    if (kind === 'any' || kind === 'email') {
      if (emails.some(e => e === t)) return 100;
      if (t.includes('@') && emails.some(e => e.includes(t))) return 90;
      if (kind === 'email' && emails.some(e => e.includes(t))) return 85;
    }

    // 3. Phone match (last 7-10 digits to handle country codes)
    if (kind === 'any' || kind === 'phone') {
      if (tDigits.length >= 7) {
        const tail = tDigits.slice(-10);
        const tail7 = tDigits.slice(-7);
        if (phones.some(p => p === tDigits || p.endsWith(tail) || tDigits.endsWith(p))) return 96;
        if (phones.some(p => p.endsWith(tail7))) return 82;
      }
    }

    // 4. Name matching (whitespace-normalized, token-aware — never matches "Blessing Joseph" to "Ekezie Blessing")
    if (kind === 'any' || kind === 'name') {
      if (fullName && (t === fullName || t === fullNameWithMiddle || t === reversedName)) {
        return 95;
      }

      const queryTokens = t.split(/\s+/).filter(Boolean);
      if (queryTokens.length >= 2) {
        // Every spoken name token must match a token in the student's name (exact or prefix >= 3 chars)
        const allTokensMatch = queryTokens.every(qt =>
          nameTokens.some(nt => nt === qt || (qt.length >= 3 && (nt.startsWith(qt) || qt.startsWith(nt))))
        );
        if (allTokensMatch) return 88;
      } else if (queryTokens.length === 1) {
        const qt = queryTokens[0];
        if (qt === first || qt === last || qt === middle) return 65;
        if (qt.length >= 3 && nameTokens.some(nt => nt.startsWith(qt))) return 55;
      }
    }

    // 5. Fallback substring match on email local-part or program/school for general queries
    if (kind === 'any') {
      if (t.length >= 4 && emails.some(e => e.includes(t))) return 60;
      if (t.length >= 4 && (program.includes(t) || school.includes(t))) return 35;
    }

    return 0;
  };

  let bestScore = 0;
  const fieldChecks: Array<[string, 'any' | 'id' | 'name' | 'email' | 'phone']> = [
    [params.studentId, 'id'],
    [params.appNumber, 'id'],
    [params.email, 'email'],
    [params.phone, 'phone'],
    [params.name, 'name'],
    [params.rawQuery, 'any'],
  ];

  // If multiple explicit fields were provided (e.g. name + email), prefer records matching both
  let matchedFieldCount = 0;
  for (const [val, kind] of fieldChecks) {
    if (!val) continue;
    const s = scoreSingleTerm(val, kind);
    if (s > 0) {
      matchedFieldCount++;
      if (s > bestScore) bestScore = s;
    }
  }

  if (bestScore === 0) return 0;
  return bestScore + (matchedFieldCount > 1 ? 5 * (matchedFieldCount - 1) : 0);
}

/**
 * Generate a clear, natural spoken summary for Vapi voice TTS,
 * specifically tailored for prospective applicants confirming admission status.
 */
function buildVoiceSummary(item: StudentLookupResultItem): string {
  const name = item.full_name || 'The student';
  const idText = item.application_number
    ? `Application Number ${item.application_number}`
    : item.student_id
      ? `Student ID ${item.student_id}`
      : '';
  const program = item.program.title || 'their chosen program';
  const intakeText = item.admission.intake ? ` for the ${item.admission.intake} intake` : '';
  const statusUpper = (item.status || '').toUpperCase();

  // Prospective portal user who hasn't submitted an application yet
  if (item.record_type === 'PROSPECTIVE_APPLICANT') {
    return `I found a portal account for ${name}${idText ? `, ${idText}` : ''}, registered under ${item.email || 'their email address'}. There is no submitted program application on file under this account yet. They can log into the Cannoga College portal to submit an application.`.replace(/\s+/g, ' ').trim();
  }

  // Build admission / enrollment status sentence
  let statusSentence = '';
  if (item.record_type === 'ENROLLED_STUDENT' || statusUpper === 'ENROLLED') {
    statusSentence = `${name} is officially enrolled in ${program}${intakeText} with status ${statusUpper.replace(/_/g, ' ').toLowerCase()}.`;
  } else if (statusUpper === 'OFFER_ACCEPTED') {
    const acceptedDate = item.admission.offer_accepted_at
      ? ` on ${formatDateForSpeech(item.admission.offer_accepted_at)}`
      : '';
    statusSentence = `Admission is confirmed: ${name} has been admitted to ${program}${intakeText} and accepted their admission offer${acceptedDate}.`;
  } else if (statusUpper === 'ADMITTED') {
    statusSentence = `Admission is confirmed: ${name} has been admitted to ${program}${intakeText}. An admission offer is ready in their portal for acceptance.`;
  } else if (statusUpper === 'PAYMENT_SUBMITTED') {
    statusSentence = `Admission is confirmed: ${name} has been admitted to ${program}${intakeText} and has submitted a tuition payment that is currently being verified.`;
  } else if (statusUpper === 'UNDER_REVIEW' || statusUpper === 'SUBMITTED') {
    statusSentence = `${name} has an active application for ${program}${intakeText}, which is currently under admissions review.`;
  } else if (statusUpper === 'DOCS_REQUIRED') {
    const note = item.admission.document_request_note ? ` Note from admissions: ${item.admission.document_request_note}.` : '';
    const docs = Array.isArray(item.admission.requested_documents) && item.admission.requested_documents.length > 0
      ? ` Requested documents: ${item.admission.requested_documents.join(', ')}.`
      : '';
    statusSentence = `${name}'s application for ${program}${intakeText} is on hold because additional documents are required.${docs}${note}`;
  } else if (statusUpper === 'DRAFT') {
    statusSentence = `${name} has started a draft application for ${program}${intakeText}, which has not been submitted yet.`;
  } else if (statusUpper === 'REJECTED') {
    statusSentence = `${name}'s application for ${program}${intakeText} was not approved.`;
  } else {
    statusSentence = `${name} is an applicant for ${program}${intakeText} with status ${statusUpper.replace(/_/g, ' ').toLowerCase() || 'on file'}.`;
  }

  // Letter of Acceptance sentence (only for active/admitted applications, never rejected/draft)
  let loaText = '';
  if (item.admission.letter_of_acceptance_issued && item.admission.is_admitted) {
    loaText = 'Their Letter of Acceptance has been issued.';
  }

  // Tuition & payment sentence (strictly based on verified payments, never falsely assuming ACCEPTED offer == paid)
  let tuitionText = '';
  const rawOfferLabel = (item.tuition.offer_type || 'tuition fee').replace(/_/g, ' ').trim();
  const offerLabel = rawOfferLabel.toLowerCase() === 'full tuition'
    ? 'full tuition payment'
    : rawOfferLabel.toLowerCase();
  if (item.tuition.full_tuition_paid) {
    tuitionText = 'Full tuition has been paid in full.';
  } else if (item.tuition.tuition_deposit_paid) {
    tuitionText = `Verified payment of ${formatCAD(item.tuition.total_paid, item.tuition.currency)} has been received.`;
    if (item.tuition.outstanding_balance > 0) {
      tuitionText += ` The remaining balance is ${formatCAD(item.tuition.outstanding_balance, item.tuition.currency)}.`;
    } else {
      tuitionText += ' There is no outstanding balance.';
    }
  } else if (item.tuition.pending_payment_amount > 0) {
    tuitionText = `A payment of ${formatCAD(item.tuition.pending_payment_amount, item.tuition.currency)} has been submitted and is awaiting verification.`;
  } else if (item.tuition.tuition_fee > 0 && statusUpper !== 'REJECTED') {
    tuitionText = `A ${offerLabel} of ${formatCAD(item.tuition.tuition_fee, item.tuition.currency)} is outstanding`;
    if (item.tuition.payment_deadline) {
      tuitionText += `, due by ${formatDateForSpeech(item.tuition.payment_deadline)}.`;
    } else {
      tuitionText += '.';
    }
  } else if (item.tuition.outstanding_balance > 0 && statusUpper !== 'REJECTED') {
    tuitionText = `There is an outstanding balance of ${formatCAD(item.tuition.outstanding_balance, item.tuition.currency)}.`;
  }

  let visaText = '';
  if (item.journey?.pal_status && item.journey.pal_status !== 'not_applicable') {
    visaText = `Provincial Attestation Letter status is ${item.journey.pal_status.replace(/_/g, ' ')}.`;
  }

  return `I found the record for ${name}${idText ? `, ${idText}` : ''}. ${statusSentence} ${loaText} ${tuitionText} ${visaText}`
    .replace(/\s+/g, ' ')
    .trim();
}

function statusPriority(item: StudentLookupResultItem): number {
  if (item.record_type === 'ENROLLED_STUDENT') return 100;
  if (item.record_type === 'APPLICANT') {
    const s = (item.status || '').toUpperCase();
    if (s === 'ENROLLED') return 95;
    if (s === 'PAYMENT_SUBMITTED') return 90;
    if (s === 'OFFER_ACCEPTED') return 88;
    if (s === 'ADMITTED') return 85;
    if (s === 'UNDER_REVIEW' || s === 'SUBMITTED') return 75;
    if (s === 'DOCS_REQUIRED') return 70;
    if (s === 'DRAFT') return 50;
    if (s === 'REJECTED') return 40;
    return 60;
  }
  return 20; // PROSPECTIVE_APPLICANT (portal account only)
}

/**
 * Main lookup function querying Supabase database across enrolled students,
 * all applications (admitted, offer accepted, under review, docs required, draft, etc.),
 * and prospective applicant portal accounts.
 */
export async function lookupStudentOrApplicant(
  params: StudentLookupParams,
  client?: ReturnType<typeof createServiceRoleClient>
): Promise<StudentLookupResponse> {
  const adminClient = client || createServiceRoleClient();

  const combinedName = normalizeText(
    params.name || [params.first_name, params.last_name].filter(Boolean).join(' ')
  );
  const searchParams = {
    rawQuery: normalizeText(params.query),
    studentId: normalizeText(params.student_id),
    appNumber: normalizeText(params.application_number),
    name: combinedName,
    email: normalizeText(params.email),
    phone: normalizeText(params.phone),
  };

  const displaySearch =
    searchParams.name ||
    searchParams.appNumber ||
    searchParams.studentId ||
    searchParams.email ||
    searchParams.phone ||
    searchParams.rawQuery;

  const recordType = params.record_type || 'all';
  const limit = Math.min(params.limit || 5, 20);

  try {
    // 1. Fetch ALL students, applications, and profiles (paginated beyond 1000-row cap, newest first)
    const [allStudents, allApps, allProfiles] = await Promise.all([
      recordType === 'applicant'
        ? Promise.resolve([])
        : fetchAllRows((from, to) =>
            adminClient
              .from('students')
              .select(`
                id, student_id, user_id, application_id, program_id, enrollment_status,
                institutional_email, personal_email, start_date, expected_graduation_date,
                tuition_deposit_paid, tuition_deposit_paid_at, full_tuition_paid, full_tuition_paid_at,
                current_stage, pal_status, study_permit_status, created_at,
                user:profiles!user_id(id, first_name, last_name, middle_name, email, phone_number, student_id, country_of_residence, role),
                course:Course!program_id(id, title, degreeLevel, duration, credits, school:School(name)),
                application:applications!application_id(id, application_number, status, intake)
              `)
              .order('created_at', { ascending: false })
              .range(from, to)
          ),
      recordType === 'student'
        ? Promise.resolve([])
        : fetchAllRows((from, to) =>
            adminClient
              .from('applications')
              .select(`
                id, user_id, course_id, student_id, application_number, status, intake, submitted_at, created_at, updated_at,
                personal_info, requested_documents, document_request_note,
                user:profiles!user_id(id, first_name, last_name, middle_name, email, phone_number, student_id, country_of_residence, role),
                course:Course!course_id(id, title, degreeLevel, duration, credits, school:School(name)),
                offers:admission_offers(id, tuition_fee, currency, payment_deadline, status, invoice_type, offer_type, invoice_pushed, document_url, accepted_at, created_at)
              `)
              .order('updated_at', { ascending: false })
              .range(from, to)
          ),
      fetchAllRows((from, to) =>
        adminClient
          .from('profiles')
          .select('id, first_name, last_name, middle_name, email, phone_number, student_id, country_of_residence, role, created_at')
          .order('created_at', { ascending: false })
          .range(from, to)
      ),
    ]);

    const profileMap = new Map<string, any>(allProfiles.map(p => [p.id, p]));

    // 2. Score enrolled students
    const scoredStudents = allStudents
      .map(s => {
        const u = ((Array.isArray(s.user) ? s.user[0] : s.user) || profileMap.get(s.user_id) || {}) as any;
        const c = (Array.isArray(s.course) ? s.course[0] : s.course) as any;
        const a = (Array.isArray(s.application) ? s.application[0] : s.application) as any;
        const school = Array.isArray(c?.school) ? c.school[0] : c?.school;

        const score = scoreCandidate(searchParams, {
          studentIds: [s.student_id, u?.student_id],
          appNumbers: [a?.application_number],
          firstName: u?.first_name,
          middleName: u?.middle_name,
          lastName: u?.last_name,
          emails: [s.institutional_email, s.personal_email, u?.email],
          phones: [u?.phone_number],
          programTitle: c?.title,
          schoolName: school?.name,
        });
        return { row: s, score };
      })
      .filter(x => x.score > 0);

    // 3. Score applications (including personal_info fallbacks if profile fields are blank)
    const scoredApps = allApps
      .map(a => {
        const u = ((Array.isArray(a.user) ? a.user[0] : a.user) || profileMap.get(a.user_id) || {}) as any;
        const c = (Array.isArray(a.course) ? a.course[0] : a.course) as any;
        const school = Array.isArray(c?.school) ? c.school[0] : c?.school;
        const pi = (a.personal_info || {}) as any;

        const score = scoreCandidate(searchParams, {
          studentIds: [u?.student_id, a.student_id],
          appNumbers: [a.application_number],
          firstName: u?.first_name || pi.first_name || pi.firstName,
          middleName: u?.middle_name || pi.middle_name || pi.middleName,
          lastName: u?.last_name || pi.last_name || pi.lastName,
          emails: [u?.email, pi.email],
          phones: [u?.phone_number, pi.phone, pi.phone_number],
          programTitle: c?.title,
          schoolName: school?.name,
        });
        return { row: a, score };
      })
      .filter(x => x.score > 0);

    // 4. Score prospective applicant profiles who don't yet have a student or application row
    const usersWithStudentOrApp = new Set<string>();
    allStudents.forEach(s => { if (s.user_id) usersWithStudentOrApp.add(s.user_id); });
    allApps.forEach(a => { if (a.user_id) usersWithStudentOrApp.add(a.user_id); });

    const scoredProspectiveProfiles = (recordType === 'student' ? [] : allProfiles)
      .filter(p => {
        if (usersWithStudentOrApp.has(p.id)) return false;
        const role = (p.role || '').toUpperCase();
        if (role && NON_APPLICANT_ROLES.has(role)) return false;
        return true;
      })
      .map(p => {
        const score = scoreCandidate(searchParams, {
          studentIds: [p.student_id],
          appNumbers: [],
          firstName: p.first_name,
          middleName: p.middle_name,
          lastName: p.last_name,
          emails: [p.email],
          phones: [p.phone_number],
        });
        return { row: p, score };
      })
      .filter(x => x.score > 0);

    // Collect IDs for matched records only to batch-fetch invoices, payments, and offers
    const studentIds = new Set<string>();
    const userIds = new Set<string>();
    const applicationIds = new Set<string>();

    scoredStudents.forEach(({ row: s }) => {
      if (s.id) studentIds.add(s.id);
      if (s.user_id) userIds.add(s.user_id);
      if (s.application_id) applicationIds.add(s.application_id);
    });

    scoredApps.forEach(({ row: a }) => {
      if (a.user_id) userIds.add(a.user_id);
      if (a.id) applicationIds.add(a.id);
    });

    const invoiceLookupIds = Array.from(new Set([...studentIds, ...userIds]));
    const studentIdArr = Array.from(studentIds);
    const appIdArr = Array.from(applicationIds);

    const [invoicesRes, paymentsRes, allOffersRes] = await Promise.all([
      invoiceLookupIds.length > 0
        ? adminClient.from('invoices').select('*').in('student_id', invoiceLookupIds)
        : Promise.resolve({ data: [] }),
      studentIdArr.length > 0
        ? adminClient.from('tuition_payments').select('*').in('student_id', studentIdArr)
        : Promise.resolve({ data: [] }),
      appIdArr.length > 0
        ? adminClient
            .from('admission_offers')
            .select(`
              id, application_id, tuition_fee, currency, payment_deadline, invoice_type, offer_type,
              invoice_pushed, document_url, status, accepted_at, created_at,
              payments:tuition_payments(*)
            `)
            .in('application_id', appIdArr)
        : Promise.resolve({ data: [] }),
    ]);

    const invoicesData = invoicesRes.data || [];
    const directPaymentsData = paymentsRes.data || [];
    const offersData = allOffersRes.data || [];

    const offersByApp = new Map<string, any[]>();
    offersData.forEach(o => {
      const list = offersByApp.get(o.application_id) || [];
      list.push(o);
      offersByApp.set(o.application_id, list);
    });
    // Sort each app's offers newest-first so primaryOffer is always the latest active offer
    for (const list of offersByApp.values()) {
      list.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    }

    const assembled: Array<{ item: StudentLookupResultItem; score: number; updatedAt: number }> = [];

    // Assemble Enrolled Students
    for (const { row: s, score } of scoredStudents) {
      const u = ((Array.isArray(s.user) ? s.user[0] : s.user) || profileMap.get(s.user_id) || {}) as any;
      const c = ((Array.isArray(s.course) ? s.course[0] : s.course) || {}) as any;
      const a = ((Array.isArray(s.application) ? s.application[0] : s.application) || {}) as any;
      const school = Array.isArray(c?.school) ? c.school[0] : c?.school;

      const relatedInvoices = invoicesData.filter(i => i.student_id === s.id || i.student_id === s.user_id);
      const totalInvoiced = relatedInvoices.reduce((sum, inv) => sum + Number(inv.amount || 0), 0);
      const invoicePaid = relatedInvoices.reduce((sum, inv) => sum + Number(inv.paid || 0), 0);
      const invoiceBalance = relatedInvoices.reduce((sum, inv) => sum + Number(inv.balance || 0), 0);

      const appOffers = s.application_id ? (offersByApp.get(s.application_id) || []) : [];
      const primaryOffer = appOffers[0] || null;

      const offerPayments = appOffers.flatMap((o: any) => o.payments || []);
      const directPayments = directPaymentsData.filter(p => p.student_id === s.id);
      const allPayments = [...offerPayments, ...directPayments];

      const verifiedPaid = allPayments
        .filter(p => ['COMPLETED', 'VERIFIED', 'PAID'].includes(String(p.status || '').toUpperCase()))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const pendingPaid = allPayments
        .filter(p => ['PENDING', 'PENDING_VERIFICATION', 'SUBMITTED'].includes(String(p.status || '').toUpperCase()))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);

      const totalPaid = invoicePaid > 0 ? invoicePaid : verifiedPaid;
      const tuitionFee = totalInvoiced > 0 ? totalInvoiced : (primaryOffer?.tuition_fee ? Number(primaryOffer.tuition_fee) : 0);
      const outstandingBalance = invoiceBalance > 0 ? invoiceBalance : Math.max(0, tuitionFee - totalPaid);

      const firstName = normalizeText(u.first_name);
      const lastName = normalizeText(u.last_name);
      const fullName = [firstName, lastName].filter(Boolean).join(' ') || 'Enrolled Student';

      const studentItem: StudentLookupResultItem = {
        record_type: 'ENROLLED_STUDENT',
        student_id: normalizeText(s.student_id || u.student_id) || `CC${s.id.slice(0, 7).toUpperCase()}`,
        application_number: a?.application_number || undefined,
        full_name: fullName,
        first_name: firstName,
        last_name: lastName,
        middle_name: normalizeText(u.middle_name) || undefined,
        email: normalizeText(s.institutional_email || s.personal_email || u.email),
        phone_number: normalizeText(u.phone_number) || undefined,
        country_of_residence: normalizeText(u.country_of_residence) || undefined,
        status: s.enrollment_status || 'ACTIVE',
        admission: {
          is_admitted: true,
          intake: a?.intake || null,
          offer_status: primaryOffer?.status || null,
          offer_type: primaryOffer?.offer_type || primaryOffer?.invoice_type || null,
          offer_accepted_at: primaryOffer?.accepted_at || null,
          letter_of_acceptance_issued: Boolean(primaryOffer?.document_url),
          invoice_issued: Boolean(primaryOffer?.invoice_pushed || relatedInvoices.length > 0),
          submitted_at: null,
        },
        program: {
          title: c.title || 'Academic Program',
          degree_level: c.degreeLevel || undefined,
          school_name: school?.name || undefined,
          duration: c.duration || undefined,
          credits: c.credits ? String(c.credits) : undefined,
        },
        tuition: {
          currency: primaryOffer?.currency || 'CAD',
          tuition_fee: tuitionFee,
          tuition_deposit_paid: Boolean(s.tuition_deposit_paid || totalPaid > 0),
          tuition_deposit_paid_at: s.tuition_deposit_paid_at,
          full_tuition_paid: Boolean(s.full_tuition_paid),
          full_tuition_paid_at: s.full_tuition_paid_at,
          total_invoiced: totalInvoiced,
          total_paid: totalPaid,
          pending_payment_amount: pendingPaid,
          outstanding_balance: outstandingBalance,
          payment_deadline: primaryOffer?.payment_deadline || relatedInvoices[0]?.due_date || null,
          offer_status: primaryOffer?.status || null,
          offer_type: primaryOffer?.offer_type || primaryOffer?.invoice_type || null,
        },
        journey: {
          current_stage: s.current_stage || undefined,
          pal_status: s.pal_status || undefined,
          study_permit_status: s.study_permit_status || undefined,
          start_date: s.start_date ? formatDateForSpeech(s.start_date) : undefined,
        },
        invoices: relatedInvoices.map(inv => ({
          invoice_number: inv.invoice_number,
          description: inv.type || 'Tuition & Fees',
          amount: Number(inv.amount || 0),
          paid: Number(inv.paid || 0),
          balance: Number(inv.balance || 0),
          status: inv.status,
          due_date: inv.due_date,
        })),
        recent_payments: allPayments.slice(0, 5).map(p => ({
          amount: Number(p.amount || 0),
          status: p.status,
          payment_method: p.payment_method,
          transaction_reference: p.transaction_reference,
          created_at: p.created_at,
        })),
        voice_summary: '',
      };

      studentItem.voice_summary = buildVoiceSummary(studentItem);
      assembled.push({
        item: studentItem,
        score,
        updatedAt: new Date(s.created_at || 0).getTime(),
      });
    }

    // Track already-listed enrolled student identifiers to avoid duplicate entries
    const enrolledAppNumbers = new Set(assembled.map(x => x.item.application_number).filter(Boolean));
    const enrolledStudentIds = new Set(assembled.map(x => x.item.student_id).filter(Boolean));

    // Assemble Applicants
    for (const { row: a, score } of scoredApps) {
      const u = ((Array.isArray(a.user) ? a.user[0] : a.user) || profileMap.get(a.user_id) || {}) as any;
      const c = ((Array.isArray(a.course) ? a.course[0] : a.course) || {}) as any;
      const school = Array.isArray(c?.school) ? c.school[0] : c?.school;
      const pi = (a.personal_info || {}) as any;

      if (
        (a.application_number && enrolledAppNumbers.has(a.application_number)) ||
        (u.student_id && enrolledStudentIds.has(normalizeText(u.student_id)))
      ) {
        continue;
      }

      const appOffers = offersByApp.get(a.id) || (Array.isArray(a.offers) ? a.offers : []);
      const primaryOffer = appOffers[0] || null;

      const relatedInvoices = invoicesData.filter(i => i.student_id === a.user_id);
      const totalInvoiced = relatedInvoices.reduce((sum, inv) => sum + Number(inv.amount || 0), 0);
      const invoicePaid = relatedInvoices.reduce((sum, inv) => sum + Number(inv.paid || 0), 0);

      const offerPayments = appOffers.flatMap((o: any) => o.payments || []);
      const verifiedPaid = offerPayments
        .filter((p: any) => ['COMPLETED', 'VERIFIED', 'PAID'].includes(String(p.status || '').toUpperCase()))
        .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);
      const pendingPaid = offerPayments
        .filter((p: any) => ['PENDING', 'PENDING_VERIFICATION', 'SUBMITTED'].includes(String(p.status || '').toUpperCase()))
        .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);

      const totalPaid = invoicePaid > 0 ? invoicePaid : verifiedPaid;
      const tuitionFee = primaryOffer?.tuition_fee
        ? Number(primaryOffer.tuition_fee)
        : totalInvoiced;
      const outstandingBalance = Math.max(0, tuitionFee - totalPaid);

      const firstName = normalizeText(u.first_name || pi.first_name || pi.firstName);
      const lastName = normalizeText(u.last_name || pi.last_name || pi.lastName);
      const fullName = [firstName, lastName].filter(Boolean).join(' ') || 'Applicant';
      const statusUpper = String(a.status || 'SUBMITTED').toUpperCase();

      const applicantItem: StudentLookupResultItem = {
        record_type: 'APPLICANT',
        student_id: normalizeText(u.student_id) || a.application_number || `APP${a.id.slice(0, 6).toUpperCase()}`,
        application_number: a.application_number || undefined,
        full_name: fullName,
        first_name: firstName,
        last_name: lastName,
        middle_name: normalizeText(u.middle_name || pi.middle_name) || undefined,
        email: normalizeText(u.email || pi.email),
        phone_number: normalizeText(u.phone_number || pi.phone || pi.phone_number) || undefined,
        country_of_residence: normalizeText(u.country_of_residence) || undefined,
        status: statusUpper,
        admission: {
          is_admitted: ADMITTED_STATUSES.has(statusUpper),
          intake: a.intake || null,
          offer_status: primaryOffer?.status || null,
          offer_type: primaryOffer?.offer_type || primaryOffer?.invoice_type || null,
          offer_accepted_at: primaryOffer?.accepted_at || null,
          letter_of_acceptance_issued: ADMITTED_STATUSES.has(statusUpper) && Boolean(primaryOffer?.document_url),
          invoice_issued: ADMITTED_STATUSES.has(statusUpper) && Boolean(primaryOffer?.invoice_pushed || relatedInvoices.length > 0),
          submitted_at: a.submitted_at || a.created_at || null,
          requested_documents: a.requested_documents || null,
          document_request_note: a.document_request_note || null,
        },
        program: {
          title: c.title || 'Applied Program',
          degree_level: c.degreeLevel || undefined,
          school_name: school?.name || undefined,
          duration: c.duration || undefined,
          credits: c.credits ? String(c.credits) : undefined,
        },
        tuition: {
          currency: primaryOffer?.currency || 'CAD',
          tuition_fee: tuitionFee,
          tuition_deposit_paid: totalPaid > 0,
          tuition_deposit_paid_at: totalPaid > 0 ? (offerPayments[0]?.created_at || null) : null,
          full_tuition_paid: tuitionFee > 0 && totalPaid >= tuitionFee,
          full_tuition_paid_at: null,
          total_invoiced: totalInvoiced || tuitionFee,
          total_paid: totalPaid,
          pending_payment_amount: pendingPaid,
          outstanding_balance: outstandingBalance,
          payment_deadline: primaryOffer?.payment_deadline || null,
          offer_status: primaryOffer?.status || null,
          offer_type: primaryOffer?.offer_type || primaryOffer?.invoice_type || null,
        },
        invoices: relatedInvoices.map(inv => ({
          invoice_number: inv.invoice_number,
          description: inv.type || 'Tuition & Fees',
          amount: Number(inv.amount || 0),
          paid: Number(inv.paid || 0),
          balance: Number(inv.balance || 0),
          status: inv.status,
          due_date: inv.due_date,
        })),
        recent_payments: offerPayments.slice(0, 5).map((p: any) => ({
          amount: Number(p.amount || 0),
          status: p.status,
          payment_method: p.payment_method,
          transaction_reference: p.transaction_reference,
          created_at: p.created_at,
        })),
        voice_summary: '',
      };

      applicantItem.voice_summary = buildVoiceSummary(applicantItem);
      assembled.push({
        item: applicantItem,
        score,
        updatedAt: new Date(a.updated_at || a.created_at || 0).getTime(),
      });
    }

    // Assemble Prospective Applicants (portal account created, no application submitted yet)
    for (const { row: p, score } of scoredProspectiveProfiles) {
      const firstName = normalizeText(p.first_name);
      const lastName = normalizeText(p.last_name);
      const fullName = [firstName, lastName].filter(Boolean).join(' ') || 'Prospective Applicant';

      const prospectiveItem: StudentLookupResultItem = {
        record_type: 'PROSPECTIVE_APPLICANT',
        student_id: normalizeText(p.student_id) || `REG${p.id.slice(0, 6).toUpperCase()}`,
        full_name: fullName,
        first_name: firstName,
        last_name: lastName,
        middle_name: normalizeText(p.middle_name) || undefined,
        email: normalizeText(p.email),
        phone_number: normalizeText(p.phone_number) || undefined,
        country_of_residence: normalizeText(p.country_of_residence) || undefined,
        status: 'ACCOUNT_CREATED_NO_APPLICATION',
        admission: {
          is_admitted: false,
          intake: null,
          offer_status: null,
          offer_type: null,
          offer_accepted_at: null,
          letter_of_acceptance_issued: false,
          invoice_issued: false,
          submitted_at: null,
        },
        program: {
          title: 'No application submitted yet',
        },
        tuition: {
          currency: 'CAD',
          tuition_fee: 0,
          tuition_deposit_paid: false,
          tuition_deposit_paid_at: null,
          full_tuition_paid: false,
          full_tuition_paid_at: null,
          total_invoiced: 0,
          total_paid: 0,
          pending_payment_amount: 0,
          outstanding_balance: 0,
          payment_deadline: null,
          offer_status: null,
          offer_type: null,
        },
        invoices: [],
        recent_payments: [],
        voice_summary: '',
      };

      prospectiveItem.voice_summary = buildVoiceSummary(prospectiveItem);
      assembled.push({
        item: prospectiveItem,
        score,
        updatedAt: new Date(p.created_at || 0).getTime(),
      });
    }

    // 5. Sort by: highest match score -> record/admission priority -> most recently updated
    assembled.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const pDiff = statusPriority(b.item) - statusPriority(a.item);
      if (pDiff !== 0) return pDiff;
      return b.updatedAt - a.updatedAt;
    });

    // If we have high-confidence exact/all-token matches (>= 85), drop noisy weak partial matches (< 70)
    const topScore = assembled[0]?.score || 0;
    const filtered = topScore >= 85
      ? assembled.filter(x => x.score >= 80)
      : assembled;

    const results = filtered.slice(0, limit).map(x => x.item);

    // 6. Build top-level voice summary
    let overallVoiceSummary = '';
    if (results.length === 0) {
      overallVoiceSummary = displaySearch
        ? `I searched our student, applicant, and admissions records for "${displaySearch}", but could not find a matching record. Could you please confirm your application number, student ID, email address, or the spelling of your full name?`
        : `Please provide your full name, application number, student ID, or email address so I can look up your admission status.`;
    } else if (results.length === 1) {
      overallVoiceSummary = results[0].voice_summary;
    } else {
      const primary = results[0];
      const remaining = results.slice(1);
      const allSameNameAndOnlyPrimaryHasApp =
        primary.record_type !== 'PROSPECTIVE_APPLICANT' &&
        remaining.every(
          r =>
            r.record_type === 'PROSPECTIVE_APPLICANT' &&
            normalizeLower(r.full_name) === normalizeLower(primary.full_name)
        );

      if (allSameNameAndOnlyPrimaryHasApp) {
        // Same applicant registered an extra portal account without an application:
        // lead directly with their real admission record!
        const extraIds = remaining.map(r => `${r.student_id}${r.email ? ` (${r.email})` : ''}`).join(', ');
        overallVoiceSummary = `${primary.voice_summary} Note: there is also an unused portal registration under ${extraIds} with no application submitted.`;
      } else {
        const summaries = results
          .map(r => {
            const ref = r.application_number
              ? `Application ${r.application_number}`
              : `Student ID ${r.student_id}`;
            const prog = r.record_type === 'PROSPECTIVE_APPLICANT'
              ? 'portal account only (no application yet)'
              : `${r.program.title} — status ${r.status.replace(/_/g, ' ').toLowerCase()}`;
            return `${r.full_name} (${ref}, ${prog})`;
          })
          .join('; ');
        overallVoiceSummary = `I found ${results.length} matching records: ${summaries}. Could you confirm your application number or email address so I can give you the exact details?`;
      }
    }

    return {
      success: true,
      count: results.length,
      message: results.length > 0 ? `Found ${results.length} record(s).` : 'No matching records found.',
      voice_summary: overallVoiceSummary,
      students: results,
    };
  } catch (err: any) {
    console.error('Error in lookupStudentOrApplicant:', err);
    return {
      success: false,
      count: 0,
      message: 'Failed to query student and applicant database.',
      voice_summary: 'I encountered a system error while accessing our student and admissions database. Please try again in a moment or speak with an admissions representative.',
      students: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Standard Vapi Tool Definition schema
 */
export const VAPI_STUDENT_LOOKUP_TOOL_DEFINITION = {
  type: 'function',
  function: {
    name: 'lookup_student',
    description:
      'Look up enrolled students, prospective applicants who are applying, or admitted applicants confirming their admission status at Cannoga College. Searches across enrolled students, all application stages (admitted, offer accepted, payment submitted, under review, documents required, draft, rejected), and registered portal accounts by full name, application number (e.g. CC0942568), student ID (e.g. CC6883340), email, or phone. Returns admission confirmation, intake term, Letter of Acceptance status, required documents, tuition deposit/balance, and payment deadlines with a voice-ready summary.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'General search term: full name, application number, student ID, email, or phone number.',
        },
        name: {
          type: 'string',
          description: 'Full name, first name, or last name of the applicant or student (e.g. "Blessing Joseph").',
        },
        application_number: {
          type: 'string',
          description: 'Application reference number (e.g. CC0942568 or SK0782734).',
        },
        student_id: {
          type: 'string',
          description: 'Student ID (e.g. CC0942568 or digits 0942568).',
        },
        email: {
          type: 'string',
          description: 'Email address of the applicant or student.',
        },
        phone: {
          type: 'string',
          description: 'Phone number of the applicant or student.',
        },
        record_type: {
          type: 'string',
          enum: ['all', 'student', 'applicant'],
          description:
            'Filter by record type: "all" (default, searches enrolled students, applicants, and prospective portal accounts), "student" (enrolled only), or "applicant" (applicants and prospective accounts only).',
        },
      },
      required: [],
    },
  },
};
