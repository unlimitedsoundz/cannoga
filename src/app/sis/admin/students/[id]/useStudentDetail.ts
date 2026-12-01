'use client';

import { useEffect, useState } from 'react';
import { getSISStudentDetail } from '../../actions';

export interface EnrollmentRow {
  id: string;
  status: string | null;
  grade: number | null;
  grade_status: string | null;
  created_at: string | null;
  module: { code: string; title: string; credits: number | null } | null;
  semester: { name: string; start_date: string | null } | null;
}

export function useStudentDetail(studentId: string | undefined) {
  const [student, setStudent] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    setLoading(true);
    getSISStudentDetail(studentId)
      .then((res: any) => {
        if (cancelled) return;
        if (res?.success && res.data) setStudent(res.data);
        else setError(res?.error || 'Student not found');
      })
      .catch((e: any) => !cancelled && setError(e?.message || 'Failed to load student'))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [studentId]);

  const enrollments: EnrollmentRow[] = Array.isArray(student?.enrollments) ? student.enrollments : [];
  return { student, enrollments, loading, error };
}

const one = (v: any) => (Array.isArray(v) ? v[0] : v);
export const moduleOf = (e: EnrollmentRow) => one(e.module) as EnrollmentRow['module'];
export const semesterOf = (e: EnrollmentRow) => one(e.semester) as EnrollmentRow['semester'];
export const creditsOf = (e: EnrollmentRow) => Number(moduleOf(e)?.credits ?? 0);

/** Graded = has a numeric grade; GPA is credit-weighted over graded modules. */
export function gpa(rows: EnrollmentRow[]): number | null {
  const graded = rows.filter((e) => e.grade !== null && e.grade !== undefined);
  const credits = graded.reduce((a, e) => a + (creditsOf(e) || 1), 0);
  if (!graded.length || !credits) return null;
  return graded.reduce((a, e) => a + Number(e.grade) * (creditsOf(e) || 1), 0) / credits;
}

export const isCurrent = (e: EnrollmentRow) => {
  const s = (e.status || '').toUpperCase();
  return s === 'REGISTERED' || s === 'ENROLLED' || s === 'IN_PROGRESS' || s === 'ACTIVE';
};

