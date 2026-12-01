'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/sis/PageHeader';
import { StatusBadge } from '@/components/sis/StatusBadge';
import { useStudentDetail, moduleOf, semesterOf, creditsOf, isCurrent } from '../useStudentDetail';

export const dynamic = 'force-dynamic';

export default function RegistrationPage() {
  const { id } = useParams();
  const { student, enrollments, loading, error } = useStudentDetail(id as string);
  const current = enrollments.filter(isCurrent);
  const terms = Array.from(new Set(current.map((e) => semesterOf(e)?.name).filter(Boolean)));

  return (
    <div className="space-y-6">
      <PageHeader title="Class Schedule" subtitle="Student registration and class schedule" />
      <div className="bg-white border border-neutral-200 p-6">
        <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900 mb-4">Current Enrollment</h3>
        {loading ? (
          <p className="text-sm text-neutral-500">Loading…</p>
        ) : error ? (
          <p className="text-sm text-rose-600">{error}</p>
        ) : current.length === 0 ? (
          <p className="text-sm text-neutral-500">Not registered in any modules this term.</p>
        ) : (
          <div className="space-y-3">
            {current.map((e) => {
              const m = moduleOf(e);
              return (
                <div key={e.id} className="flex justify-between items-center p-3 bg-neutral-50 border border-neutral-200">
                  <div>
                    <p className="text-sm font-medium text-neutral-900">{m?.code} - {m?.title}</p>
                    <p className="text-xs text-neutral-500">{semesterOf(e)?.name || 'No term'} • {creditsOf(e)} credits</p>
                  </div>
                  <StatusBadge status={(e.status || '').toLowerCase()} />
                </div>
              );
            })}
          </div>
        )}
      </div>
      {!loading && !error && (
        <div className="bg-white border border-neutral-200 p-6">
          <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900 mb-4">Registration Status</h3>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</dt><dd className="font-medium text-neutral-900 mt-1"><StatusBadge status={student?.registration_status || 'not_started'} /></dd></div>
            <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Credits</dt><dd className="font-medium text-neutral-900 mt-1">{current.reduce((a, e) => a + creditsOf(e), 0)}</dd></div>
            <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Term</dt><dd className="font-medium text-neutral-900 mt-1">{terms.join(', ') || '—'}</dd></div>
            <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Last Updated</dt><dd className="font-medium text-neutral-900 mt-1">{student?.updated_at ? new Date(student.updated_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</dd></div>
          </div>
        </div>
      )}
    </div>
  );
}
