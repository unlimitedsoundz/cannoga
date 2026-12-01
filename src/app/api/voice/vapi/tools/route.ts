import { voiceWebhookDenied } from '@/lib/auth/guards';
import { NextRequest, NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/utils/supabase/server-admin';
import {
  lookupStudentOrApplicant,
  VAPI_STUDENT_LOOKUP_TOOL_DEFINITION,
  type StudentLookupParams,
} from '@/lib/voice/student-lookup';
import { getToolByName } from '@/lib/voice/tools';

export const runtime = 'nodejs';

const LOOKUP_TOOL_NAMES = new Set([
  'lookup_student',
  'lookup_applicant',
  'lookup_student_or_applicant',
  'student_lookup',
  'applicant_lookup',
  'check_admission',
  'confirm_admission',
  'check_admission_status',
  'check_application_status',
  'get_application_status',
]);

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

function normalizeLookupParams(
  args: Record<string, any>,
  toolName: string,
  callerPhone?: string
): StudentLookupParams {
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

  const hasExplicitIdentifier = Boolean(
    query || name || student_id || application_number || email || explicitPhone
  );

  // Only fall back to caller phone when the model did not pass any explicit search identifier
  const phone = explicitPhone || (!hasExplicitIdentifier ? callerPhone : undefined);

  const rawRecordType = args.record_type || args.recordType;
  const defaultRecordType =
    toolName === 'lookup_applicant' || toolName === 'applicant_lookup' ? 'applicant' : 'all';

  return {
    query,
    student_id,
    name,
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    application_number,
    record_type: (rawRecordType || defaultRecordType) as StudentLookupParams['record_type'],
    limit: args.limit ? Number(args.limit) : 5,
  };
}

/**
 * Extract normalized tool calls from all supported Vapi webhook payload shapes:
 * - message.toolCalls: [{ id, function: { name, arguments } }]
 * - message.toolCallList: [{ id, name, arguments }]
 * - message.toolWithToolCallList: [{ name, toolCall: { id, parameters } }]
 */
function extractVapiToolCalls(message: any): Array<{ id: string; name: string; args: Record<string, any> }> {
  if (!message || typeof message !== 'object') return [];

  if (Array.isArray(message.toolCallList) && message.toolCallList.length > 0) {
    return message.toolCallList.map((tc: any, idx: number) => ({
      id: tc.id || `tool_call_${idx}`,
      name: tc.name || tc.function?.name || 'lookup_student',
      args: parseArgs(tc.arguments ?? tc.parameters ?? tc.function?.arguments),
    }));
  }

  if (Array.isArray(message.toolCalls) && message.toolCalls.length > 0) {
    return message.toolCalls.map((tc: any, idx: number) => ({
      id: tc.id || `tool_call_${idx}`,
      name: tc.function?.name || tc.name || 'lookup_student',
      args: parseArgs(tc.function?.arguments ?? tc.arguments ?? tc.parameters),
    }));
  }

  if (Array.isArray(message.toolWithToolCallList) && message.toolWithToolCallList.length > 0) {
    return message.toolWithToolCallList.map((entry: any, idx: number) => ({
      id: entry.toolCall?.id || `tool_call_${idx}`,
      name: entry.name || entry.toolCall?.name || 'lookup_student',
      args: parseArgs(entry.toolCall?.parameters ?? entry.toolCall?.arguments),
    }));
  }

  return [];
}

/**
 * Handle Vapi Tool Calls and Custom Tool Webhooks
 * Compatible with Vapi Server Tools, Assistant tool-calls, and direct HTTP invocations.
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

  // 1. Standard Vapi tool-calls webhook (supports toolCalls, toolCallList, toolWithToolCallList)
  const message = body?.message;
  const vapiCalls = message?.type === 'tool-calls' ? extractVapiToolCalls(message) : [];

  if (vapiCalls.length > 0) {
    const callMetadata = message.call || {};
    const callerPhone = callMetadata.customer?.number || body.caller_phone;

    const results = await Promise.all(
      vapiCalls.map(async ({ id: toolCallId, name: toolName, args }) => {
        if (LOOKUP_TOOL_NAMES.has(toolName)) {
          const lookupParams = normalizeLookupParams(args, toolName, callerPhone);
          const lookupRes = await lookupStudentOrApplicant(lookupParams, adminClient);
          return {
            toolCallId,
            result: lookupRes.voice_summary || lookupRes.message,
          };
        }

        // Fallback to other registered voice tools if requested by Vapi
        const generalTool = getToolByName(toolName);
        if (generalTool) {
          try {
            const context = {
              callId: callMetadata.id || 'vapi-' + Date.now(),
              sessionId: callMetadata.id || 'vapi-session',
              callerPhone,
              adminClient,
            };
            const toolExecRes = await generalTool.execute(args, context as any);
            return {
              toolCallId,
              result: toolExecRes.message || JSON.stringify(toolExecRes.data || toolExecRes),
            };
          } catch (err: any) {
            return {
              toolCallId,
              result: `Error executing ${toolName}: ${err.message}`,
            };
          }
        }

        return {
          toolCallId,
          result: `Unknown tool: ${toolName}`,
        };
      })
    );

    return NextResponse.json({ results });
  }

  // 2. Single toolCall wrapper: { toolCall: { id, function: { name, arguments } } }
  const singleToolCall = body.toolCall || body.tool_call;
  if (singleToolCall) {
    const callId = singleToolCall.id || 'call_default';
    const fnName = singleToolCall.function?.name || singleToolCall.name || 'lookup_student';
    const fnArgs = parseArgs(singleToolCall.function?.arguments ?? singleToolCall.arguments ?? singleToolCall.parameters);
    const lookupParams = normalizeLookupParams(fnArgs, fnName, body.caller_phone || body.callerPhone);

    const lookupRes = await lookupStudentOrApplicant(lookupParams, adminClient);
    return NextResponse.json({
      results: [
        {
          toolCallId: callId,
          result: lookupRes.voice_summary || lookupRes.message,
        },
      ],
      ...lookupRes,
    });
  }

  // 3. Direct single tool call or direct arguments payload
  const toolName = body.tool_name || body.toolName || 'lookup_student';
  const rawArgs = parseArgs(body.arguments || body.args || body);
  const lookupParams = normalizeLookupParams(rawArgs, toolName, body.caller_phone || body.callerPhone);

  const lookupResult = await lookupStudentOrApplicant(lookupParams, adminClient);

  return NextResponse.json({
    results: [
      {
        toolCallId: body.id || 'tool_student_lookup',
        result: lookupResult.voice_summary,
      },
    ],
    ...lookupResult,
  });
}

/**
 * Return tool definition and configuration guide for Vapi, or perform a live search via GET params.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get('query') || searchParams.get('q') || undefined;
  const student_id = searchParams.get('student_id') || searchParams.get('studentId') || undefined;
  const name = searchParams.get('name') || searchParams.get('full_name') || undefined;
  const email = searchParams.get('email') || undefined;
  const phone = searchParams.get('phone') || undefined;
  const application_number =
    searchParams.get('application_number') || searchParams.get('applicationNumber') || undefined;

  if (query || student_id || name || email || phone || application_number) {
    const adminClient = createServiceRoleClient();
    const result = await lookupStudentOrApplicant(
      {
        query,
        student_id,
        name,
        email,
        phone,
        application_number,
        record_type: (searchParams.get('record_type') as any) || 'all',
        limit: searchParams.get('limit') ? Number(searchParams.get('limit')) : 5,
      },
      adminClient
    );
    return NextResponse.json(result);
  }

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://cannogacollege.ca').replace(/\/$/, '');
  return NextResponse.json({
    tool: VAPI_STUDENT_LOOKUP_TOOL_DEFINITION,
    vapi_configuration: {
      type: 'function',
      server_url: `${siteUrl}/api/voice/vapi/tools/`,
      instructions:
        'In your Vapi dashboard, add a Custom Tool / Server Tool. Set Server URL to this endpoint (with trailing slash) and copy the "tool" object into the tool definition.',
    },
  });
}
