import { supabase } from '../lib/supabase';
import type { BilingualText } from '../data/mock/types';
import { isUuid } from './lmsService';

export type CertificateStatus = 'pending_approval' | 'approved' | 'rejected';

export interface LiveCertificateRecord {
  id: string;
  studentId: string;
  studentEmail: string;
  courseId: string;
  courseSlug: string;
  certificateCode: string;
  status: CertificateStatus;
  studentName: BilingualText;
  courseTitle: BilingualText;
  courseHours: number;
  completionDate: string; // YYYY-MM-DD
  instructorName: BilingualText;
  instructorTitle: BilingualText;
  customNote: BilingualText;
  rejectionReason?: string | null;
  requestedAt: string;
  issuedAt?: string | null;
  reviewedAt?: string | null;
}

export async function fetchMyCertificates(): Promise<{
  certificates: LiveCertificateRecord[];
  error: string | null;
}> {
  if (!supabase) return { certificates: [], error: null };
  const { data, error } = await supabase.rpc('rpc_get_my_certificates');
  if (error) return { certificates: [], error: error.message };

  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  const certificates: LiveCertificateRecord[] = rows.map((r) => ({
    id: String(r.id ?? ''),
    studentId: String(r.student_id ?? ''),
    studentEmail: String(r.student_email ?? ''),
    courseId: String(r.course_id ?? ''),
    courseSlug: String(r.course_slug ?? ''),
    certificateCode: String(r.certificate_code ?? ''),
    status: (r.status as CertificateStatus) ?? 'pending_approval',
    studentName: {
      ar: String(r.student_name_ar ?? r.student_name_en ?? ''),
      en: String(r.student_name_en ?? r.student_name_ar ?? ''),
    },
    courseTitle: {
      ar: String(r.course_title_ar ?? r.course_title_en ?? ''),
      en: String(r.course_title_en ?? r.course_title_ar ?? ''),
    },
    courseHours: Number(r.course_hours ?? 1),
    completionDate: String(r.completion_date ?? new Date().toISOString().slice(0, 10)),
    instructorName: {
      ar: String(r.instructor_name_ar ?? r.instructor_name_en ?? 'فريق أكاديمية أثر'),
      en: String(r.instructor_name_en ?? r.instructor_name_ar ?? 'ATHAR ACADEMY Faculty'),
    },
    instructorTitle: {
      ar: String(r.instructor_title_ar ?? 'محاضر الدورة'),
      en: String(r.instructor_title_en ?? 'Course Instructor'),
    },
    customNote: {
      ar: String(r.custom_note_ar ?? ''),
      en: String(r.custom_note_en ?? ''),
    },
    rejectionReason: typeof r.rejection_reason === 'string' ? r.rejection_reason : null,
    requestedAt: String(r.requested_at ?? ''),
    issuedAt: typeof r.issued_at === 'string' ? r.issued_at : null,
    reviewedAt: typeof r.reviewed_at === 'string' ? r.reviewed_at : null,
  }));

  return { certificates, error: null };
}

export async function studentRequestCertificate(input: {
  courseId: string;
  preferredNameAr?: string;
  preferredNameEn?: string;
}): Promise<{
  ok: boolean;
  certificateId?: string;
  certificateCode?: string;
  status?: CertificateStatus;
  error?: string;
}> {
  if (!supabase || !isUuid(input.courseId)) {
    return { ok: false, error: 'Invalid course ID.' };
  }
  const { data, error } = await supabase.rpc('rpc_student_request_certificate', {
    p_course_id: input.courseId,
    p_preferred_name_ar: input.preferredNameAr?.trim() || null,
    p_preferred_name_en: input.preferredNameEn?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    certificateId: String(payload.certificate_id ?? ''),
    certificateCode: String(payload.certificate_code ?? ''),
    status: (payload.status as CertificateStatus) ?? 'pending_approval',
  };
}

export interface ReviewCertificateInput {
  certificateId: string;
  action: 'approve' | 'update' | 'reject';
  studentNameAr?: string;
  studentNameEn?: string;
  courseTitleAr?: string;
  courseTitleEn?: string;
  courseHours?: number;
  completionDate?: string;
  instructorNameAr?: string;
  instructorNameEn?: string;
  customNoteAr?: string;
  customNoteEn?: string;
  rejectionReason?: string;
}

export async function instructorReviewCertificate(
  input: ReviewCertificateInput,
): Promise<{ ok: boolean; status?: CertificateStatus; error?: string }> {
  if (!supabase || !isUuid(input.certificateId)) {
    return { ok: false, error: 'Invalid certificate ID.' };
  }
  const { data, error } = await supabase.rpc('rpc_instructor_review_certificate', {
    p_certificate_id: input.certificateId,
    p_action: input.action,
    p_student_name_ar: input.studentNameAr ?? null,
    p_student_name_en: input.studentNameEn ?? null,
    p_course_title_ar: input.courseTitleAr ?? null,
    p_course_title_en: input.courseTitleEn ?? null,
    p_course_hours: typeof input.courseHours === 'number' ? input.courseHours : null,
    p_completion_date: input.completionDate || null,
    p_instructor_name_ar: input.instructorNameAr ?? null,
    p_instructor_name_en: input.instructorNameEn ?? null,
    p_custom_note_ar: input.customNoteAr ?? null,
    p_custom_note_en: input.customNoteEn ?? null,
    p_rejection_reason: input.rejectionReason ?? null,
  });
  if (error) return { ok: false, error: error.message };
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    status: (payload.status as CertificateStatus) ?? 'approved',
  };
}
