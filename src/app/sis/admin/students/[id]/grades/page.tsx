'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/sis/PageHeader';
import { useStudentDetail, gpa, creditsOf, isCurrent } from '../useStudentDetail';

export const dynamic = 'force-dynamic';

export default function GradesPage() {
  const { id } = useParams();
  const { enrollments, loading, error } = useStudentDetail(id as string);

  const graded = enrollments.filter((e) => e.grade !== null && e.grade !== undefined);
  const cumulative = gpa(enrollments);
  const termRows = enrollments.filter(isCurrent);
  const term = gpa(termRows);
  const creditsCompleted = graded.reduce((a, e) => a + creditsOf(e), 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Grades" subtitle="Student grade summary" />
      <div className="bg-white border border-neutral-200 p-6">
        <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900 mb-4">Grade Summary</h3>
        {loading ? (
          <p className="text-sm text-neutral-500">Loading…</p>
        ) : error ? (
          <p className="text-sm text-rose-600">{error}</p>
        ) : graded.length === 0 ? (
          <p className="text-sm text-neutral-500">No grades recorded yet.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">Cumulative GPA</span><span className="font-medium text-neutral-900">{cumulative !== null ? cumulative.toFixed(2) : 'N/A'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Current Term GPA</span><span className="font-medium text-neutral-900">{term !== null ? term.toFixed(2) : 'N/A'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Credits Graded</span><span className="font-medium text-neutral-900">{creditsCompleted}</span></div>
          </div>
        )}
      </div>
    </div>
  );
}
