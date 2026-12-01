'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/sis/PageHeader';
import { GradeTable } from '@/components/sis/GradeTable';
import { useStudentDetail, gpa, moduleOf, semesterOf, creditsOf, EnrollmentRow } from '../useStudentDetail';

export const dynamic = 'force-dynamic';

export default function AcademicRecordPage() {
  const { id } = useParams();
  const { enrollments, loading, error } = useStudentDetail(id as string);

  const termOf = (e: EnrollmentRow) => semesterOf(e)?.name || 'Unassigned';
  const termStart = (e: EnrollmentRow) => semesterOf(e)?.start_date || '';
  const sorted = [...enrollments].sort((a, b) => termStart(a).localeCompare(termStart(b)));

  const grades = sorted.map((e) => {
    const m = moduleOf(e);
    const hasGrade = e.grade !== null && e.grade !== undefined;
    return {
      id: e.id,
      courseCode: m?.code || '—',
      courseTitle: m?.title || 'Unknown module',
      subject: '',
      credits: creditsOf(e),
      term: termOf(e),
      grade: hasGrade ? Number(e.grade).toFixed(2) : 'IP',
      gradePoints: hasGrade ? Number(e.grade) * creditsOf(e) : 0,
      status: hasGrade ? (e.grade_status === 'CANAL' ? 'Posted' : 'Provisional') : (e.status || 'Registered').replace(/_/g, ' '),
    };
  });

  const terms = Array.from(new Set(sorted.map(termOf)));
  const termSummary = terms.map((t) => {
    const rows = sorted.filter((e) => termOf(e) === t);
    const graded = rows.filter((e) => e.grade !== null && e.grade !== undefined);
    return {
      term: t,
      attempted: rows.reduce((a, e) => a + creditsOf(e), 0),
      completed: graded.reduce((a, e) => a + creditsOf(e), 0),
      gpa: gpa(rows),
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Academic Record" subtitle="Student transcript and grade history" />
      {loading ? (
        <div className="bg-white border border-neutral-200 p-6 text-sm text-neutral-500">Loading…</div>
      ) : error ? (
        <div className="bg-white border border-neutral-200 p-6 text-sm text-rose-600">{error}</div>
      ) : enrollments.length === 0 ? (
        <div className="bg-white border border-neutral-200 p-6 text-sm text-neutral-500">No module enrollments or grades on record yet.</div>
      ) : (
        <>
          <div className="bg-white border border-neutral-200 p-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900 mb-4">Term Summary</h3>
            <div className="space-y-2">
              {termSummary.map((ts) => (
                <div key={ts.term} className="flex justify-between items-center p-2 bg-neutral-50">
                  <span className="text-sm font-medium text-neutral-900">{ts.term}</span>
                  <div className="flex items-center gap-4 text-xs text-neutral-500">
                    <span>{ts.attempted} credits attempted</span>
                    <span>{ts.completed} credits graded</span>
                    <span className="font-bold text-neutral-900">GPA: {ts.gpa !== null ? ts.gpa.toFixed(2) : 'N/A'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white border border-neutral-200">
            <div className="p-4 border-b border-neutral-200">
              <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-900">Grade History</h3>
            </div>
            <GradeTable grades={grades} />
          </div>
        </>
      )}
    </div>
  );
}
