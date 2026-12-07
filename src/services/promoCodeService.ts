import { supabase } from '../lib/supabase';
import type { BilingualText } from '../data/mock/types';
import { isUuid } from './lmsService';

export type PromoCodeScope = 'all_courses' | 'instructor_courses';

export interface PromoCodeRecord {
  id: string;
  code: string;
  descriptionAr: string;
  descriptionEn: string;
  discountPercent: number;
  assignedInstructorId: string | null;
  assignedInstructorName: BilingualText | null;
  assignedInstructorEmail: string | null;
  scope: PromoCodeScope;
  maxUniqueStudents: number;
  maxCoursesPerStudent: number;
  startsAt: string;
  expiresAt: string;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  usedStudentsCount: number;
  remainingStudents: number;
  totalRedemptions: number;
  totalDiscountAmount: number;
}

export interface PromoValidationResult {
  valid: boolean;
  reasonCode: string;
  messageAr: string;
  messageEn: string;
  promoCodeId: string | null;
  code: string | null;
  discountPercent: number | null;
  originalPrice: number | null;
  discountAmount: number | null;
  finalPrice: number | null;
  currency: string | null;
}

export interface UpsertPromoCodeInput {
  id?: string | null;
  code: string;
  discountPercent: number;
  maxUniqueStudents: number;
  maxCoursesPerStudent: number;
  expiresAt: string;
  startsAt?: string;
  assignedInstructorId?: string | null;
  scope?: PromoCodeScope;
  descriptionAr?: string;
  descriptionEn?: string;
  isActive?: boolean;
}

function mapPromoCodeRow(r: Record<string, unknown>): PromoCodeRecord {
  const maxUniqueStudents = Number(r.max_unique_students ?? 1);
  const usedStudentsCount = Number(r.used_students_count ?? 0);
  const nameAr =
    typeof r.assigned_instructor_name_ar === 'string' && r.assigned_instructor_name_ar.trim()
      ? r.assigned_instructor_name_ar
      : null;
  const nameEn =
    typeof r.assigned_instructor_name_en === 'string' && r.assigned_instructor_name_en.trim()
      ? r.assigned_instructor_name_en
      : null;

  return {
    id: String(r.id ?? ''),
    code: String(r.code ?? ''),
    descriptionAr: String(r.description_ar ?? ''),
    descriptionEn: String(r.description_en ?? ''),
    discountPercent: Number(r.discount_percent ?? 0),
    assignedInstructorId:
      typeof r.assigned_instructor_id === 'string' ? r.assigned_instructor_id : null,
    assignedInstructorName:
      nameAr || nameEn ? { ar: nameAr ?? nameEn ?? '', en: nameEn ?? nameAr ?? '' } : null,
    assignedInstructorEmail:
      typeof r.assigned_instructor_email === 'string' ? r.assigned_instructor_email : null,
    scope: r.scope === 'instructor_courses' ? 'instructor_courses' : 'all_courses',
    maxUniqueStudents,
    maxCoursesPerStudent: Number(r.max_courses_per_student ?? 1),
    startsAt: String(r.starts_at ?? ''),
    expiresAt: String(r.expires_at ?? ''),
    isActive: Boolean(r.is_active),
    createdBy: typeof r.created_by === 'string' ? r.created_by : null,
    createdAt: String(r.created_at ?? ''),
    updatedAt: String(r.updated_at ?? ''),
    usedStudentsCount,
    remainingStudents:
      typeof r.remaining_students === 'number'
        ? r.remaining_students
        : Math.max(0, maxUniqueStudents - usedStudentsCount),
    totalRedemptions: Number(r.total_redemptions ?? 0),
    totalDiscountAmount: Number(r.total_discount_amount ?? 0),
  };
}

export async function validatePromoCode(
  code: string,
  courseId: string,
): Promise<{ result: PromoValidationResult | null; error: string | null }> {
  if (!supabase) return { result: null, error: 'Supabase client is not configured.' };
  if (!isUuid(courseId)) return { result: null, error: 'Invalid course ID.' };

  const { data, error } = await supabase.rpc('rpc_validate_promo_code', {
    p_code: code.trim(),
    p_course_id: courseId,
  });

  if (error) return { result: null, error: error.message };
  if (!data || typeof data !== 'object') {
    return { result: null, error: 'Unexpected validation response.' };
  }

  const row = data as Record<string, unknown>;
  return {
    result: {
      valid: Boolean(row.valid),
      reasonCode: String(row.reason_code ?? 'unknown'),
      messageAr: String(row.message_ar ?? ''),
      messageEn: String(row.message_en ?? ''),
      promoCodeId: typeof row.promo_code_id === 'string' ? row.promo_code_id : null,
      code: typeof row.code === 'string' ? row.code : null,
      discountPercent: row.discount_percent != null ? Number(row.discount_percent) : null,
      originalPrice: row.original_price != null ? Number(row.original_price) : null,
      discountAmount: row.discount_amount != null ? Number(row.discount_amount) : null,
      finalPrice: row.final_price != null ? Number(row.final_price) : null,
      currency: typeof row.currency === 'string' ? row.currency : null,
    },
    error: null,
  };
}

export async function fetchAdminPromoCodes(): Promise<{
  promoCodes: PromoCodeRecord[];
  error: string | null;
}> {
  if (!supabase) return { promoCodes: [], error: 'Supabase client is not configured.' };

  const { data, error } = await supabase.rpc('rpc_admin_get_promo_codes');
  if (error) return { promoCodes: [], error: error.message };

  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  return {
    promoCodes: rows.map(mapPromoCodeRow),
    error: null,
  };
}

export async function upsertAdminPromoCode(input: UpsertPromoCodeInput): Promise<{
  promoCode: PromoCodeRecord | null;
  error: string | null;
}> {
  if (!supabase) return { promoCode: null, error: 'Supabase client is not configured.' };

  const { data, error } = await supabase.rpc('rpc_admin_upsert_promo_code', {
    p_id: input.id ?? null,
    p_code: input.code.trim().toUpperCase(),
    p_discount_percent: input.discountPercent,
    p_max_unique_students: input.maxUniqueStudents,
    p_max_courses_per_student: input.maxCoursesPerStudent,
    p_expires_at: input.expiresAt,
    p_starts_at: input.startsAt ?? new Date().toISOString(),
    p_assigned_instructor_id: input.assignedInstructorId || null,
    p_scope: input.scope ?? 'all_courses',
    p_description_ar: input.descriptionAr ?? '',
    p_description_en: input.descriptionEn ?? '',
    p_is_active: input.isActive ?? true,
  });

  if (error) return { promoCode: null, error: error.message };
  if (!data || typeof data !== 'object') {
    return { promoCode: null, error: 'Unexpected response while saving promo code.' };
  }

  return {
    promoCode: mapPromoCodeRow(data as Record<string, unknown>),
    error: null,
  };
}

export async function toggleAdminPromoCode(
  promoId: string,
  isActive: boolean,
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) return { ok: false, error: 'Supabase client is not configured.' };
  if (!isUuid(promoId)) return { ok: false, error: 'Invalid promo code ID.' };

  const { error } = await supabase.rpc('rpc_admin_toggle_promo_code', {
    p_promo_id: promoId,
    p_is_active: isActive,
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

export async function fetchInstructorMyPromoCodes(): Promise<{
  promoCodes: PromoCodeRecord[];
  error: string | null;
}> {
  if (!supabase) return { promoCodes: [], error: 'Supabase client is not configured.' };

  const { data, error } = await supabase.rpc('rpc_instructor_get_my_promo_codes');
  if (error) return { promoCodes: [], error: error.message };

  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  return {
    promoCodes: rows.map(mapPromoCodeRow),
    error: null,
  };
}
