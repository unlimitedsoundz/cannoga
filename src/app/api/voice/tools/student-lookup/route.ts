import { voiceWebhookDenied } from '@/lib/auth/guards';
import { NextRequest, NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';
import {
  lookupStudentOrApplicant,
  VAPI_STUDENT_LOOKUP_TOOL_DEFINITION,
  type StudentLookupParams,
} from '@/lib/voice/student-lookup';

export const runtime = 'nodejs';

function parseArgs(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null ? parsed : { query: raw };
    } catch {
      return { query: raw };
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function buildParams(args: Record<string, any>, callerPhone?: string): StudentLookupParams {
  const firstName = args.first_name || args.firstName;
  const lastName = args.last_name || args.lastName;
  const name =
    args.name ||
    args.full_name ||
    args.fullName ||
    args.student_name ||
    args.studentName ||
    args.applicant_name ||
    args.applicantName ||
    ([firstName, lastName].filter(Boolean).join(' ') || undefined);

  const query = args.query || args.search || args.search_term || args.q;
  const student_id = args.student_id || args.studentId;
  const application_number =
    args.application_number || args.applicationNumber || args.application_id || args.applicationId;
  const email = args.email || args.email_address || args.emailAddress;
  const explicitPhone = args.phone || args.phone_number || args.phoneNumber;

  const hasExplicit = Boolean(query || name || student_id || application_number || email || explicitPhone);
  const phone = explicitPhone || (!hasExplicit ? callerPhone : undefined);

  return {
    query,
    student_id,
    name,
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    application_number,
    record_type: (args.record_type || args.recordType || 'all') as StudentLookupParams['record_type'],
    limit: args.limit ? Number(args.limit) : 5,
  };
}

/**
 * Dedicated Student and Applicant Lookup Endpoint
 * Supports direct REST calls and all Vapi Voice Agent Custom Tool webhook formats.
 */
export async function POST(request: NextRequest) {
  const voiceDenied = await voiceWebhookDenied(request);
  if (voiceDenied) return voiceDenied;
  const adminClient = createServiceRoleClient();

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // Check for Vapi tool-calls format (toolCallList, toolCalls, or toolWithToolCallList)
  const message = body?.message;
  if (message && message.type === 'tool-calls') {
    const callerPhone = message.call?.customer?.number;
    const rawList: Array<{ id: string; args: Record<string, any> }> = Array.isArray(message.toolCallList)
      ? message.toolCallList.map((tc: any, i: number) => ({
          id: tc.id || `call_${i}`,
          args: parseArgs(tc.arguments ?? tc.parameters ?? tc.function?.arguments),
        }))
      : Array.isArray(message.toolCalls)
        ? message.toolCalls.map((tc: any, i: number) => ({
            id: tc.id || `call_${i}`,
            args: parseArgs(tc.function?.arguments ?? tc.arguments ?? tc.parameters),
          }))
        : Array.isArray(message.toolWithToolCallList)
          ? message.toolWithToolCallList.map((e: any, i: number) => ({
              id: e.toolCall?.id || `call_${i}`,
              args: parseArgs(e.toolCall?.parameters ?? e.toolCall?.arguments),
            }))
          : [];

    if (rawList.length > 0) {
      const results = await Promise.all(
        rawList.map(async ({ id, args }) => {
          const lookupRes = await lookupStudentOrApplicant(buildParams(args, callerPhone), adminClient);
          return {
            toolCallId: id,
            result: lookupRes.voice_summary || lookupRes.message,
          };
        })
      );
      return NextResponse.json({ results });
    }
  }

  // Handle direct toolCall wrapper if present
  const toolCall = body.toolCall || body.tool_call;
  if (toolCall) {
    const args = parseArgs(toolCall.function?.arguments ?? toolCall.arguments ?? toolCall.parameters);
    const lookupRes = await lookupStudentOrApplicant(
      buildParams(args, body.caller_phone || body.callerPhone),
      adminClient
    );
    return NextResponse.json({
      results: [{ toolCallId: toolCall.id || 'call_0', result: lookupRes.voice_summary }],
      ...lookupRes,
    });
  }

  // Direct arguments payload
  const args = parseArgs(body.arguments || body.args || body);
  const params = buildParams(args, body.caller_phone || body.callerPhone);

  const lookupResult = await lookupStudentOrApplicant(params, adminClient);

  return NextResponse.json({
    results: [
      {
        toolCallId: body.id || 'student_lookup',
        result: lookupResult.voice_summary,
      },
    ],
    ...lookupResult,
  });
}

/**
 * Handle GET requests with query parameters or return tool schema
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get('query') || searchParams.get('q');
  const studentId = searchParams.get('student_id') || searchParams.get('studentId');
  const name = searchParams.get('name') || searchParams.get('full_name');
  const email = searchParams.get('email');
  const phone = searchParams.get('phone');
  const appNumber = searchParams.get('application_number') || searchParams.get('applicationNumber');
  const recordType = (searchParams.get('record_type') || searchParams.get('recordType') || 'all') as any;

  if (query || studentId || name || email || phone || appNumber) {
    const adminClient = createServiceRoleClient();
    const result = await lookupStudentOrApplicant(
      {
        query: query || undefined,
        student_id: studentId || undefined,
        name: name || undefined,
        email: email || undefined,
        phone: phone || undefined,
        application_number: appNumber || undefined,
        record_type: recordType,
        limit: searchParams.get('limit') ? Number(searchParams.get('limit')) : 5,
      },
      adminClient
    );

    return NextResponse.json(result);
  }

  return NextResponse.json({
    tool: VAPI_STUDENT_LOOKUP_TOOL_DEFINITION,
    sample_queries: [
      '?name=Blessing%20Joseph',
      '?application_number=CC0942568',
      '?student_id=CC6883340',
      '?email=sassyblesso8@gmail.com',
      '?query=Blessing%20Joseph&record_type=applicant',
    ],
  });
}
