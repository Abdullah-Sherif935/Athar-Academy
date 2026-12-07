import { supabase } from '../lib/supabase';
import type { BilingualText } from '../data/mock/types';
import type { ModerationPostItem } from '../data/mock/instructor';
import type { CommunityPostItem } from '../data/mock/student';
import { isUuid } from './lmsService';

export interface CourseCommunityRecord {
  courseId: string;
  courseSlug: string;
  title: BilingualText;
  description: BilingualText;
  createdBy: string;
  isActive: boolean;
  createdAt: BilingualText;
}

export interface DirectMessageEntry {
  id: string;
  senderId: string;
  senderRole: 'student' | 'instructor';
  content: string;
  createdAt: string;
  timeLabel: BilingualText;
}

export interface LiveConversationRecord {
  id: string;
  courseId: string;
  courseSlug: string;
  courseTitle: BilingualText;
  unreadCount: number;
  updatedAt: string;
  otherUserId: string;
  otherName: BilingualText;
  otherInitials: string;
  otherInstructorSlug?: string;
  otherRole: 'student' | 'instructor';
  messages: DirectMessageEntry[];
}

export interface LiveMessagingContact {
  courseId: string;
  courseSlug: string;
  courseTitle: BilingualText;
  userId: string;
  name: BilingualText;
  initials: string;
  role: 'student' | 'instructor';
  instructorSlug?: string;
}

export interface LiveAnnouncementRecord {
  id: string;
  courseId: string;
  courseSlug: string;
  title: string;
  body: string;
  status: 'draft' | 'published';
  recipientsCount: number;
  createdAt: BilingualText;
  publishedAt?: BilingualText;
}

function formatTimeLabel(iso?: string | null): BilingualText {
  if (!iso) return { ar: 'الآن', en: 'Just now' };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { ar: iso, en: iso };
  return {
    ar: date.toLocaleString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    en: date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export async function fetchMyCommunityHub(): Promise<{
  communities: CourseCommunityRecord[];
  studentPosts: CommunityPostItem[];
  instructorPosts: ModerationPostItem[];
  error: string | null;
}> {
  if (!supabase) {
    return { communities: [], studentPosts: [], instructorPosts: [], error: null };
  }
  const { data, error } = await supabase.rpc('rpc_get_my_community_hub');
  if (error) {
    return { communities: [], studentPosts: [], instructorPosts: [], error: error.message };
  }
  const payload = (data ?? {}) as {
    communities?: Array<Record<string, unknown>>;
    posts?: Array<Record<string, unknown>>;
  };

  const communities: CourseCommunityRecord[] = (payload.communities ?? []).map((c) => ({
    courseId: String(c.course_id ?? ''),
    courseSlug: String(c.course_slug ?? ''),
    title: {
      ar: String(c.title_ar ?? c.title_en ?? ''),
      en: String(c.title_en ?? c.title_ar ?? ''),
    },
    description: {
      ar: String(c.description_ar ?? ''),
      en: String(c.description_en ?? c.description_ar ?? ''),
    },
    createdBy: String(c.created_by ?? ''),
    isActive: Boolean(c.is_active ?? true),
    createdAt: formatTimeLabel(typeof c.created_at === 'string' ? c.created_at : null),
  }));

  const rawPosts = payload.posts ?? [];
  const instructorPosts: ModerationPostItem[] = rawPosts.map((p) => {
    const rawReplies = Array.isArray(p.replies) ? (p.replies as Array<Record<string, unknown>>) : [];
    const titleStr = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : null;
    const contentStr = String(p.content ?? '');
    return {
      id: String(p.id ?? ''),
      courseSlug: String(p.course_slug ?? ''),
      authorName: {
        ar: String(p.author_name_ar ?? 'عضو'),
        en: String(p.author_name_en ?? 'Member'),
      },
      authorRole: p.author_role === 'instructor' ? 'instructor' : 'student',
      initials: String(p.author_initials ?? 'AT'),
      timeLabel: formatTimeLabel(typeof p.created_at === 'string' ? p.created_at : null),
      title: titleStr ? { ar: titleStr, en: titleStr } : undefined,
      content: { ar: contentStr, en: contentStr },
      likes: Number(p.likes_count ?? 0),
      isPinned: Boolean(p.is_pinned),
      isAnnouncement: Boolean(p.is_announcement),
      isHidden: Boolean(p.is_hidden),
      replies: rawReplies.map((r) => {
        const rc = String(r.content ?? '');
        return {
          id: String(r.id ?? ''),
          authorName: {
            ar: String(r.author_name_ar ?? 'عضو'),
            en: String(r.author_name_en ?? 'Member'),
          },
          authorRole: r.author_role === 'instructor' ? 'instructor' : 'student',
          initials: String(r.author_initials ?? 'AT'),
          timeLabel: formatTimeLabel(typeof r.created_at === 'string' ? r.created_at : null),
          content: { ar: rc, en: rc },
        };
      }),
    };
  });

  const studentPosts: CommunityPostItem[] = instructorPosts
    .filter((p) => !p.isHidden)
    .map((p) => ({
      id: p.id,
      courseSlug: p.courseSlug,
      authorName: p.authorName,
      authorRole: p.authorRole,
      initials: p.initials,
      timeLabel: p.timeLabel,
      title: p.title,
      content: p.content,
      likes: p.likes ?? 0,
      likedByMe: false,
      isPinned: p.isPinned,
      isAnnouncement: p.isAnnouncement,
      replies: p.replies,
    }));

  return { communities, studentPosts, instructorPosts, error: null };
}

export async function instructorCreateCourseCommunity(input: {
  courseId: string;
  titleAr: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !isUuid(input.courseId)) {
    return { ok: false, error: 'Invalid course ID.' };
  }
  const { error } = await supabase.rpc('rpc_instructor_create_course_community', {
    p_course_id: input.courseId,
    p_title_ar: input.titleAr,
    p_title_en: input.titleEn ?? input.titleAr,
    p_description_ar: input.descriptionAr ?? '',
    p_description_en: input.descriptionEn ?? input.descriptionAr ?? '',
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function fetchMyMessagingHub(): Promise<{
  conversations: LiveConversationRecord[];
  contacts: LiveMessagingContact[];
  error: string | null;
}> {
  if (!supabase) return { conversations: [], contacts: [], error: null };
  const { data, error } = await supabase.rpc('rpc_get_my_messaging_hub');
  if (error) return { conversations: [], contacts: [], error: error.message };

  const payload = (data ?? {}) as {
    conversations?: Array<Record<string, unknown>>;
    contacts?: Array<Record<string, unknown>>;
  };

  const conversations: LiveConversationRecord[] = (payload.conversations ?? []).map((c) => {
    const rawMsgs = Array.isArray(c.messages) ? (c.messages as Array<Record<string, unknown>>) : [];
    return {
      id: String(c.id ?? ''),
      courseId: String(c.course_id ?? ''),
      courseSlug: String(c.course_slug ?? ''),
      courseTitle: {
        ar: String(c.course_title_ar ?? c.course_title_en ?? ''),
        en: String(c.course_title_en ?? c.course_title_ar ?? ''),
      },
      unreadCount: Number(c.unread_count ?? 0),
      updatedAt: String(c.updated_at ?? ''),
      otherUserId: String(c.other_user_id ?? ''),
      otherName: {
        ar: String(c.other_name_ar ?? 'مستخدم'),
        en: String(c.other_name_en ?? 'User'),
      },
      otherInitials: String(c.other_initials ?? 'AT'),
      otherInstructorSlug:
        typeof c.other_instructor_slug === 'string' ? c.other_instructor_slug : undefined,
      otherRole: c.other_role === 'instructor' ? 'instructor' : 'student',
      messages: rawMsgs.map((m) => ({
        id: String(m.id ?? ''),
        senderId: String(m.sender_id ?? ''),
        senderRole: m.sender_role === 'instructor' ? 'instructor' : 'student',
        content: String(m.content ?? ''),
        createdAt: String(m.created_at ?? ''),
        timeLabel: formatTimeLabel(typeof m.created_at === 'string' ? m.created_at : null),
      })),
    };
  });

  const contacts: LiveMessagingContact[] = (payload.contacts ?? []).map((ct) => ({
    courseId: String(ct.course_id ?? ''),
    courseSlug: String(ct.course_slug ?? ''),
    courseTitle: {
      ar: String(ct.course_title_ar ?? ct.course_title_en ?? ''),
      en: String(ct.course_title_en ?? ct.course_title_ar ?? ''),
    },
    userId: String(ct.user_id ?? ''),
    name: {
      ar: String(ct.name_ar ?? ''),
      en: String(ct.name_en ?? ''),
    },
    initials: String(ct.initials ?? 'AT'),
    role: ct.role === 'instructor' ? 'instructor' : 'student',
    instructorSlug: typeof ct.instructor_slug === 'string' ? ct.instructor_slug : undefined,
  }));

  return { conversations, contacts, error: null };
}

export async function instructorBroadcastCourseMessage(input: {
  courseId: string;
  title: string;
  body: string;
  postToCommunity?: boolean;
}): Promise<{ ok: boolean; recipientsCount: number; postedToCommunity: boolean; error?: string }> {
  if (!supabase || !isUuid(input.courseId)) {
    return { ok: false, recipientsCount: 0, postedToCommunity: false, error: 'Invalid course ID.' };
  }
  const { data, error } = await supabase.rpc('rpc_instructor_broadcast_course_message', {
    p_course_id: input.courseId,
    p_title: input.title,
    p_body: input.body,
    p_post_to_community: Boolean(input.postToCommunity),
  });
  if (error) {
    return { ok: false, recipientsCount: 0, postedToCommunity: false, error: error.message };
  }
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    recipientsCount: Number(payload.recipients_count ?? 0),
    postedToCommunity: Boolean(payload.posted_to_community),
  };
}

export async function fetchMyAnnouncements(): Promise<{
  announcements: LiveAnnouncementRecord[];
  error: string | null;
}> {
  if (!supabase) return { announcements: [], error: null };
  const { data, error } = await supabase.rpc('rpc_get_my_announcements');
  if (error) return { announcements: [], error: error.message };

  const list = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  const announcements: LiveAnnouncementRecord[] = list.map((a) => ({
    id: String(a.id ?? ''),
    courseId: String(a.course_id ?? ''),
    courseSlug: String(a.course_slug ?? ''),
    title: String(a.title ?? ''),
    body: String(a.body ?? ''),
    status: a.status === 'published' ? 'published' : 'draft',
    recipientsCount: Number(a.recipients_count ?? 0),
    createdAt: formatTimeLabel(typeof a.created_at === 'string' ? a.created_at : null),
    publishedAt:
      typeof a.published_at === 'string' ? formatTimeLabel(a.published_at) : undefined,
  }));

  return { announcements, error: null };
}
