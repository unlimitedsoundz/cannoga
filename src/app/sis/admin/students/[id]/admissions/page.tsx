'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/sis/PageHeader';
import { StatusBadge } from '@/components/sis/StatusBadge';
import { useStudentDetail } from '../useStudentDetail';

export const dynamic = 'force-dynamic';

const one = (v: any) => (Array.isArray(v) ? v[0] : v);
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

export default function AdmissionsPage() {
  const { id } = useParams();
  const { student, loading, error } = useStudentDetail(id as string);
  const app = one(student?.application);

  return (
    <div className="space-y-6">
      <PageHeader title="Admissions" subtitle="Application and admissions review" />
      <div className="bg-white border border-neutral-200 p-6">
        <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900 mb-4">Application Status</h3>
        {loading ? (
          <p className="text-sm text-neutral-500">Loading…</p>
        ) : error ? (
          <p className="text-sm text-rose-600">{error}</p>
        ) : !app ? (
          <p className="text-sm text-neutral-500">No linked application.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">Application No.</span><span className="font-medium text-neutral-900">{app.application_number || '—'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Application Status</span><StatusBadge status={(app.status || '—').toLowerCase()} /></div>
            <div className="flex justify-between"><span className="text-neutral-500">Program Applied</span><span className="font-medium text-neutral-900">{one(app.course)?.title || '—'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Submitted</span><span className="font-medium text-neutral-900">{fmt(app.submitted_at || app.created_at)}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Enrolled (student record created)</span><span className="font-medium text-neutral-900">{fmt(student?.created_at)}</span></div>
          </div>
        )}
      </div>
    </div>
  );
}
