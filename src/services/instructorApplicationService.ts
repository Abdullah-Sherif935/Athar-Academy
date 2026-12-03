import { supabase } from '../lib/supabase';

export type InstructorApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface InstructorApplicationRecord {
  id: string;
  userId: string;
  email: string;
  fullNameAr: string;
  fullNameEn: string;
  titleAr: string;
  titleEn: string;
  bioAr: string;
  bioEn: string;
  avatarUrl: string | null;
  expertise: string[];
  linkedinUrl: string | null;
  websiteUrl: string | null;
  status: InstructorApplicationStatus;
  rejectionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface SubmitInstructorApplicationInput {
  fullNameAr: string;
  fullNameEn: string;
  titleAr: string;
  titleEn: string;
  bioAr: string;
  bioEn: string;
  avatarUrl?: string | null;
  expertise: string[];
  linkedinUrl?: string | null;
  websiteUrl?: string | null;
}

const AVATAR_ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

function cropImageToSquareJpeg(file: File, size = 400): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const minSide = Math.min(img.width, img.height);
        const sx = Math.round((img.width - minSide) / 2);
        const sy = Math.round((img.height - minSide) / 2);

        const out = Math.min(size, minSide);
        const canvas = document.createElement('canvas');
        canvas.width = out;
        canvas.height = out;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, out, out);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Failed to encode avatar image'));
          },
          'image/jpeg',
          0.88,
        );
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid image file'));
    };
    img.src = objectUrl;
  });
}

export async function uploadProfileAvatar(
  userId: string,
  file: File,
): Promise<{ publicUrl: string | null; error: string | null }> {
  if (!supabase) return { publicUrl: null, error: 'Supabase is not configured.' };
  if (file.size > AVATAR_MAX_BYTES) {
    return { publicUrl: null, error: 'Image exceeds 5 MB limit.' };
  }
  if (!AVATAR_ALLOWED_MIME.has(file.type)) {
    return { publicUrl: null, error: 'Only JPG, PNG, or WebP images are supported.' };
  }

  let croppedBlob: Blob;
  try {
    croppedBlob = await cropImageToSquareJpeg(file, 400);
  } catch (err) {
    return {
      publicUrl: null,
      error: err instanceof Error ? err.message : 'Failed to process image.',
    };
  }

  const path = `${userId}/avatar-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from('avatars').upload(path, croppedBlob, {
    upsert: true,
    contentType: 'image/jpeg',
  });

  if (error) {
    return { publicUrl: null, error: error.message };
  }

  const { data } = supabase.storage.from('avatars').getPublicUrl(path);
  return { publicUrl: data.publicUrl, error: null };
}

function mapApplicationRow(row: Record<string, unknown>): InstructorApplicationRecord {
  const prof = Array.isArray(row.profiles)
    ? (row.profiles[0] as Record<string, unknown> | undefined)
    : (row.profiles as Record<string, unknown> | undefined);

  const rawExpertise = Array.isArray(row.expertise) ? row.expertise : [];
  const expertise = rawExpertise
    .map((item) => (typeof item === 'string' ? item : ''))
    .filter(Boolean);

  return {
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    email: String(prof?.email ?? ''),
    fullNameAr: String(row.full_name_ar ?? ''),
    fullNameEn: String(row.full_name_en ?? ''),
    titleAr: String(row.title_ar ?? ''),
    titleEn: String(row.title_en ?? ''),
    bioAr: String(row.bio_ar ?? ''),
    bioEn: String(row.bio_en ?? ''),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    expertise,
    linkedinUrl: row.linkedin_url ? String(row.linkedin_url) : null,
    websiteUrl: row.website_url ? String(row.website_url) : null,
    status: (row.status as InstructorApplicationStatus) ?? 'pending',
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    createdAt: String(row.created_at ?? ''),
  };
}

export async function fetchMyInstructorApplication(
  userId: string,
): Promise<{ data: InstructorApplicationRecord | null; error: string | null }> {
  if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase
    .from('instructor_applications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  return {
    data: data ? mapApplicationRow(data as Record<string, unknown>) : null,
    error: null,
  };
}

export async function submitInstructorApplication(
  input: SubmitInstructorApplicationInput,
): Promise<{ ok: boolean; applicationId?: string; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('rpc_submit_instructor_application', {
    p_full_name_ar: input.fullNameAr.trim(),
    p_full_name_en: input.fullNameEn.trim(),
    p_title_ar: input.titleAr.trim(),
    p_title_en: input.titleEn.trim(),
    p_bio_ar: input.bioAr.trim(),
    p_bio_en: input.bioEn.trim(),
    p_avatar_url: input.avatarUrl?.trim() || null,
    p_expertise: input.expertise,
    p_linkedin_url: input.linkedinUrl?.trim() || null,
    p_website_url: input.websiteUrl?.trim() || null,
  });

  if (error) return { ok: false, error: error.message };
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    applicationId: payload.application_id ? String(payload.application_id) : undefined,
  };
}

export async function fetchAllInstructorApplications(): Promise<{
  data: InstructorApplicationRecord[];
  error: string | null;
}> {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase
    .from('instructor_applications')
    .select('*, profiles:user_id (email)')
    .order('created_at', { ascending: false });

  if (error) return { data: [], error: error.message };
  return {
    data: (data ?? []).map((row) => mapApplicationRow(row as Record<string, unknown>)),
    error: null,
  };
}

export async function approveInstructorApplication(
  applicationId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await supabase.rpc('rpc_approve_instructor_application', {
    p_application_id: applicationId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function rejectInstructorApplication(
  applicationId: string,
  reason?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await supabase.rpc('rpc_reject_instructor_application', {
    p_application_id: applicationId,
    p_reason: reason?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
