'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/sis/PageHeader';
import { StatusBadge } from '@/components/sis/StatusBadge';
import { useStudentDetail } from '../useStudentDetail';

export const dynamic = 'force-dynamic';

const one = (v: any) => (Array.isArray(v) ? v[0] : v);
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

export default function AcademicsPage() {
  const { id } = useParams();
  const { student, loading, error } = useStudentDetail(id as string);
  const program = one(student?.program) || one(one(student?.application)?.course);
  const school = one(program?.school);

  return (
    <div className="space-y-6">
      <PageHeader title="Academics" subtitle="Academic programs and course enrollment" />
      <div className="bg-white border border-neutral-200 p-6">
        <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900 mb-4">Current Enrollment</h3>
        {loading ? (
          <p className="text-sm text-neutral-500">Loading…</p>
        ) : error ? (
          <p className="text-sm text-rose-600">{error}</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">Program</span><span className="font-medium text-neutral-900">{program?.title || '—'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">School</span><span className="font-medium text-neutral-900">{school?.name || '—'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Status</span><StatusBadge status={(student?.enrollment_status || '—').toLowerCase()} /></div>
            <div className="flex justify-between"><span className="text-neutral-500">Start Date</span><span className="font-medium text-neutral-900">{fmt(student?.start_date)}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Expected Graduation</span><span className="font-medium text-neutral-900">{fmt(student?.expected_graduation)}</span></div>
          </div>
        )}
      </div>
    </div>
  );
}
