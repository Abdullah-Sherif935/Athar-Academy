import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../../../app/providers/AuthProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import {
  fetchMyCertificates,
  studentRequestCertificate,
  type LiveCertificateRecord,
} from '../../../services/certificateService';
import {
  fetchMyCommunityHub,
  fetchMyMessagingHub,
  type CourseCommunityRecord,
  type LiveMessagingContact,
} from '../../../services/communicationService';
import {
  dbCreateCommunityComment,
  dbCreateCommunityPost,
  dbMarkConversationRead,
  dbSendMessage,
  dbUpsertNotificationPreferences,
  isUuid,
  rpcCreateOrGetConversation,
  rpcUpsertLessonProgress,
} from '../../../services/lmsService';
import type { DisputeCategory, EnrollmentDispute } from '../../../data/mock/admin';
import {
  INITIAL_CERTIFICATES,
  INITIAL_COMMUNITY_POSTS,
  INITIAL_CONVERSATIONS,
  INITIAL_NOTIFICATION_PREFS,
  INITIAL_STUDENT_PROFILE,
  type CommunityPostItem,
  type ConversationItem,
  type CourseAvailabilityState,
  type DemoStudentProfile,
  type EnrolledCourseRecord,
  type EnrollmentRequestRecord,
  type StudentCertificate,
  type StudentNotification,
  type StudentNotificationPreferences,
} from '../../../data/mock/student';
import {
  calculateWeightedCourseProgress,
  type WeightedCourseProgress,
} from '../../../utils/videoDuration';
import {
  lessonRequiresVideoWatch,
  REQUIRED_VIDEO_WATCH_PERCENT,
  type LessonWatchProgress,
} from '../../../utils/watchTracker';

const DEMO_ACTIVE_KEY = 'athar-student-demo-active';

function readInitialDemoActive(): boolean {
  try {
    return window.localStorage.getItem(DEMO_ACTIVE_KEY) === 'true';
  } catch {
    return false;
  }
}

export interface StudentDemoContextValue {
  isDemoActive: boolean;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  resetDemoData: () => void;
  profile: DemoStudentProfile;
  updateProfile: (patch: Partial<DemoStudentProfile>) => void;
  enrolledCourses: EnrolledCourseRecord[];
  enrollmentRequests: EnrollmentRequestRecord[];
  myDisputes: EnrollmentDispute[];
  submitDispute: (enrollmentId: string, category: DisputeCategory, description: string) => void;
  getCourseAvailability: (courseSlug: string) => CourseAvailabilityState;
  getLatestRequestForCourse: (courseSlug: string) => EnrollmentRequestRecord | undefined;
  requestEnrollment: (
    courseSlug: string,
    studentMessage?: string,
    promoCode?: string,
  ) => { ok: boolean; reason?: 'enrolled' | 'pending' | 'closed' };
  toggleLessonComplete: (
    courseSlug: string,
    lessonId: string,
  ) => { ok: boolean; reason?: 'watch_threshold'; watchPercent?: number };
  isLessonUnlocked: (courseSlug: string, lessonId: string) => boolean;
  getCourseProgress: (courseSlug: string) => WeightedCourseProgress;
  lessonNotes: Record<string, string>;
  saveLessonNote: (courseSlug: string, lessonId: string, note: string) => void;
  playbackPositions: Record<string, number>;
  savePlaybackPosition: (courseSlug: string, lessonId: string, seconds: number) => void;
  watchProgressByLesson: Record<string, LessonWatchProgress>;
  saveWatchProgress: (
    courseSlug: string,
    lessonId: string,
    progress: LessonWatchProgress,
    playbackSeconds?: number,
  ) => void;
  communities: CourseCommunityRecord[];
  refreshCommunicationHub: () => Promise<void>;
  posts: CommunityPostItem[];
  addPost: (courseSlug: string, content: string) => void;
  addReply: (postId: string, content: string) => void;
  toggleLikePost: (postId: string) => void;
  conversations: ConversationItem[];
  messagingContacts: LiveMessagingContact[];
  startConversationWithInstructor: (
    courseId: string,
    instructorUserId: string,
  ) => Promise<{ conversationId: string | null; error?: string }>;
  sendMessage: (conversationId: string, text: string) => void;
  markConversationRead: (conversationId: string) => void;
  notifications: StudentNotification[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  certificates: StudentCertificate[];
  liveCertificates: LiveCertificateRecord[];
  requestCourseCertificate: (
    courseSlug: string,
    preferredNameAr?: string,
    preferredNameEn?: string,
  ) => Promise<{ ok: boolean; certificateCode?: string; error?: string }>;
  refreshCertificates: () => Promise<void>;
  notificationPrefs: StudentNotificationPreferences;
  updateNotificationPref: (key: keyof StudentNotificationPreferences, value: boolean) => void;
}

const StudentDemoContext = createContext<StudentDemoContextValue | null>(null);

export function StudentDemoProvider({ children }: { children: ReactNode }) {
  const { user, profile: authProfile, hasRole } = useAuth();
  const isStudentUser = Boolean(user && hasRole('student'));
  const platform = usePlatformDemo();

  const [isDemoActive, setIsDemoActive] = useState<boolean>(readInitialDemoActive);
  const [profile, setProfile] = useState<DemoStudentProfile>(INITIAL_STUDENT_PROFILE);
  const [lessonNotes, setLessonNotes] = useState<Record<string, string>>({});
  const [playbackPositions, setPlaybackPositions] = useState<Record<string, number>>({});
  const [watchProgressByLesson, setWatchProgressByLesson] = useState<
    Record<string, LessonWatchProgress>
  >({});
  const [communities, setCommunities] = useState<CourseCommunityRecord[]>([]);
  const [posts, setPosts] = useState<CommunityPostItem[]>(
    import.meta.env.DEV ? INITIAL_COMMUNITY_POSTS : [],
  );
  const [conversations, setConversations] = useState<ConversationItem[]>(
    import.meta.env.DEV ? INITIAL_CONVERSATIONS : [],
  );
  const [messagingContacts, setMessagingContacts] = useState<LiveMessagingContact[]>([]);
  const [certificates, setCertificates] = useState<StudentCertificate[]>(
    import.meta.env.DEV ? INITIAL_CERTIFICATES : [],
  );
  const [liveCertificates, setLiveCertificates] = useState<LiveCertificateRecord[]>([]);
  const [notificationPrefs, setNotificationPrefs] =
    useState<StudentNotificationPreferences>(INITIAL_NOTIFICATION_PREFS);

  // Sync real student profile, notes, and playback positions from Supabase when authenticated as student
  useEffect(() => {
    if (!user) {
      setProfile(INITIAL_STUDENT_PROFILE);
      setLessonNotes({});
      setPlaybackPositions({});
      setWatchProgressByLesson({});
      setCommunities([]);
      setMessagingContacts([]);
      setLiveCertificates([]);
      if (!import.meta.env.DEV) {
        setPosts([]);
        setConversations([]);
        setCertificates([]);
      }
      return;
    }
    if (!isStudentUser || !authProfile) return;
    setProfile((prev) => ({
      ...prev,
      fullName: {
        ar: authProfile.full_name_ar || authProfile.full_name_en || prev.fullName.ar,
        en: authProfile.full_name_en || authProfile.full_name_ar || prev.fullName.en,
      },
      initials: authProfile.initials || prev.initials,
      email: authProfile.email || user.email || prev.email,
    }));
  }, [authProfile, isStudentUser, user]);

  useEffect(() => {
    if (!isStudentUser) return;
    setLessonNotes(platform.hydratedLessonNotes);
  }, [isStudentUser, platform.hydratedLessonNotes]);

  useEffect(() => {
    if (!isStudentUser) return;
    setPlaybackPositions(platform.hydratedPlaybackPositions);
  }, [isStudentUser, platform.hydratedPlaybackPositions]);

  useEffect(() => {
    if (!isStudentUser) return;
    setWatchProgressByLesson(platform.hydratedWatchProgress);
  }, [isStudentUser, platform.hydratedWatchProgress]);

  const getFlatPublishedLessonIds = useCallback(
    (courseSlug: string): string[] => {
      const course = platform.courses.find((c) => c.slug === courseSlug);
      if (!course) return [];
      return course.modules.flatMap((mod) =>
        mod.lessons.filter((l) => l.status === 'published').map((l) => l.id),
      );
    },
    [platform.courses],
  );

  const activeEnrolledCourses = useMemo(
    () =>
      platform.studentEnrolledCourses
        .filter((e) => !e.isSuspended)
        .map((e) => {
          const publishedIds = getFlatPublishedLessonIds(e.courseSlug);
          const resolvedLastLessonId =
            e.lastLessonId && publishedIds.includes(e.lastLessonId)
              ? e.lastLessonId
              : (publishedIds[0] ?? e.lastLessonId);
          return resolvedLastLessonId === e.lastLessonId
            ? e
            : { ...e, lastLessonId: resolvedLastLessonId };
        }),
    [getFlatPublishedLessonIds, platform.studentEnrolledCourses],
  );

  const enterDemoMode = useCallback(() => {
    setIsDemoActive(true);
    try {
      window.localStorage.setItem(DEMO_ACTIVE_KEY, 'true');
    } catch {
      // ignore
    }
  }, []);

  const exitDemoMode = useCallback(() => {
    setIsDemoActive(false);
    try {
      window.localStorage.removeItem(DEMO_ACTIVE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const resetDemoData = useCallback(() => {
    platform.resetAllPlatformDemo();
    setProfile(INITIAL_STUDENT_PROFILE);
    setLessonNotes({});
    setPosts(INITIAL_COMMUNITY_POSTS);
    setConversations(INITIAL_CONVERSATIONS);
    setCertificates(INITIAL_CERTIFICATES);
    setNotificationPrefs(INITIAL_NOTIFICATION_PREFS);
  }, [platform]);

  const updateProfile = useCallback((patch: Partial<DemoStudentProfile>) => {
    setProfile((prev) => ({ ...prev, ...patch }));
  }, []);

  const getLatestRequestForCourse = useCallback(
    (courseSlug: string) =>
      platform.enrollmentRequests.find((req) => req.courseSlug === courseSlug),
    [platform.enrollmentRequests],
  );

  const getCourseProgress = useCallback(
    (courseSlug: string): WeightedCourseProgress => {
      const course = platform.courses.find((c) => c.slug === courseSlug);
      const publishedLessons = course
        ? course.modules.flatMap((mod) =>
          mod.lessons.filter((l) => l.status === 'published' && !l.isHiddenByAdmin),
        )
        : [];
      const record = platform.studentEnrolledCourses.find((item) => item.courseSlug === courseSlug);
      return calculateWeightedCourseProgress(publishedLessons, record?.completedLessonIds ?? []);
    },
    [platform.courses, platform.studentEnrolledCourses],
  );

  const isLessonUnlocked = useCallback(
    (courseSlug: string, lessonId: string) => {
      const lessonIds = getFlatPublishedLessonIds(courseSlug);
      const idx = lessonIds.indexOf(lessonId);
      if (idx <= 0) return true;
      const record = platform.studentEnrolledCourses.find((item) => item.courseSlug === courseSlug);
      if (!record) return false;
      const prevLessonId = lessonIds[idx - 1];
      return (
        record.completedLessonIds.includes(lessonId) ||
        record.completedLessonIds.includes(prevLessonId)
      );
    },
    [getFlatPublishedLessonIds, platform.studentEnrolledCourses],
  );

  const toggleLessonComplete = useCallback(
    (
      courseSlug: string,
      lessonId: string,
    ): { ok: boolean; reason?: 'watch_threshold'; watchPercent?: number } => {
      const lessonIds = getFlatPublishedLessonIds(courseSlug);
      const rec = platform.studentEnrolledCourses.find((e) => e.courseSlug === courseSlug);
      const alreadyDone = Boolean(rec?.completedLessonIds.includes(lessonId));
      const willBeCompleted = !alreadyDone;

      const key = `${courseSlug}:${lessonId}`;
      const watchInfo = watchProgressByLesson[key];
      const currentWatchPct = watchInfo?.watchPercent ?? 0;

      if (willBeCompleted) {
        const course = platform.courses.find((c) => c.slug === courseSlug);
        const lessonObj = course?.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId);
        if (lessonObj && lessonRequiresVideoWatch(lessonObj) && currentWatchPct < REQUIRED_VIDEO_WATCH_PERCENT) {
          return { ok: false, reason: 'watch_threshold', watchPercent: currentWatchPct };
        }
      }

      platform.setStudentEnrolledCourses((prev) =>
        prev.map((record) => {
          if (record.courseSlug !== courseSlug) return record;
          const nextCompleted = alreadyDone
            ? record.completedLessonIds.filter((id) => id !== lessonId)
            : [...record.completedLessonIds, lessonId];

          const nextIdx = lessonIds.indexOf(lessonId) + 1;
          const nextLessonId =
            !alreadyDone && nextIdx < lessonIds.length ? lessonIds[nextIdx] : lessonId;

          return {
            ...record,
            completedLessonIds: nextCompleted,
            lastLessonId: nextLessonId,
            lastAccessedLabel: { ar: 'الآن', en: 'Just now' },
          };
        }),
      );
      const courseDbId = platform.getCourseDbId(courseSlug);
      if (user && courseDbId && isUuid(lessonId)) {
        void rpcUpsertLessonProgress({
          courseId: courseDbId,
          lessonId,
          isCompleted: willBeCompleted,
          watchedSeconds: watchInfo?.watchedSeconds,
          watchedRanges: watchInfo?.watchedRanges,
        }).then(({ error }) => {
          if (error) {
            // Roll back optimistic toggle if server rejected completion (e.g. <90% watched)
            platform.setStudentEnrolledCourses((prev) =>
              prev.map((record) => {
                if (record.courseSlug !== courseSlug) return record;
                const reverted = alreadyDone
                  ? Array.from(new Set([...record.completedLessonIds, lessonId]))
                  : record.completedLessonIds.filter((id) => id !== lessonId);
                return { ...record, completedLessonIds: reverted };
              }),
            );
          }
        });
      }
      return { ok: true, watchPercent: currentWatchPct };
    },
    [getFlatPublishedLessonIds, platform, user, watchProgressByLesson],
  );

  const saveLessonNote = useCallback(
    (courseSlug: string, lessonId: string, note: string) => {
      setLessonNotes((prev) => ({ ...prev, [`${courseSlug}:${lessonId}`]: note }));
      const courseDbId = platform.getCourseDbId(courseSlug);
      if (user && courseDbId && isUuid(lessonId)) {
        void rpcUpsertLessonProgress({
          courseId: courseDbId,
          lessonId,
          notes: note,
        });
      }
    },
    [platform, user],
  );

  const saveWatchProgress = useCallback(
    (
      courseSlug: string,
      lessonId: string,
      progress: LessonWatchProgress,
      playbackSeconds?: number,
    ) => {
      const key = `${courseSlug}:${lessonId}`;
      setWatchProgressByLesson((prev) => {
        const existing = prev[key];
        if (
          existing &&
          existing.watchPercent > progress.watchPercent &&
          existing.watchedSeconds === progress.watchedSeconds
        ) {
          return prev;
        }
        return { ...prev, [key]: progress };
      });
      if (typeof playbackSeconds === 'number' && Number.isFinite(playbackSeconds)) {
        setPlaybackPositions((prev) => ({ ...prev, [key]: Math.max(0, Math.round(playbackSeconds)) }));
      }
      const courseDbId = platform.getCourseDbId(courseSlug);
      if (user && courseDbId && isUuid(lessonId)) {
        void (async () => {
          const { supabase } = await import('../../../lib/supabase');
          const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
          if (!data?.session) return;
          await rpcUpsertLessonProgress({
            courseId: courseDbId,
            lessonId,
            playbackSeconds:
              typeof playbackSeconds === 'number' ? Math.max(0, Math.round(playbackSeconds)) : undefined,
            watchedSeconds: progress.watchedSeconds,
            watchedRanges: progress.watchedRanges,
          });
        })();
      }
    },
    [platform, user],
  );

  const savePlaybackPosition = useCallback(
    (courseSlug: string, lessonId: string, seconds: number) => {
      const clamped = Math.max(0, Math.round(seconds));
      setPlaybackPositions((prev) => ({ ...prev, [`${courseSlug}:${lessonId}`]: clamped }));
      const courseDbId = platform.getCourseDbId(courseSlug);
      if (user && courseDbId && isUuid(lessonId)) {
        void (async () => {
          const { supabase } = await import('../../../lib/supabase');
          const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
          if (!data?.session) return; // Skip unmount flush if user just signed out
          await rpcUpsertLessonProgress({
            courseId: courseDbId,
            lessonId,
            playbackSeconds: clamped,
          });
        })();
      }
    },
    [platform, user],
  );

  const refreshCommunicationHub = useCallback(async () => {
    if (!isStudentUser) {
      setCommunities([]);
      setMessagingContacts([]);
      return;
    }
    const [commRes, msgRes] = await Promise.all([
      fetchMyCommunityHub(),
      fetchMyMessagingHub(),
    ]);
    if (!commRes.error) {
      setCommunities(commRes.communities.filter((c) => c.isActive));
      setPosts(commRes.studentPosts);
    }
    if (!msgRes.error) {
      setMessagingContacts(msgRes.contacts.filter((c) => c.role === 'instructor'));
      setConversations(
        msgRes.conversations.map((c) => ({
          id: c.id,
          instructorSlug: c.otherInstructorSlug ?? '',
          courseSlug: c.courseSlug,
          unreadCount: c.unreadCount,
          otherUserId: c.otherUserId,
          participantName: c.otherName,
          participantInitials: c.otherInitials,
          courseTitle: c.courseTitle,
          messages: c.messages.map((m) => ({
            id: m.id,
            sender: m.senderRole,
            content: { ar: m.content, en: m.content },
            timeLabel: m.timeLabel,
          })),
        })),
      );
    }
  }, [isStudentUser]);

  const refreshCertificates = useCallback(async () => {
    if (!isStudentUser || !user) {
      setLiveCertificates([]);
      return;
    }
    const res = await fetchMyCertificates();
    if (!res.error) {
      const ownCerts = res.certificates.filter((c) => c.studentId === user.id);
      setLiveCertificates(ownCerts);
      setCertificates(
        ownCerts
          .filter((c) => c.status === 'approved')
          .map((c) => ({
            id: c.id,
            courseSlug: c.courseSlug,
            certificateCode: c.certificateCode,
            issuedLabel: { ar: c.completionDate, en: c.completionDate },
          })),
      );
    }
  }, [isStudentUser, user]);

  const requestCourseCertificate = useCallback(
    async (
      courseSlug: string,
      preferredNameAr?: string,
      preferredNameEn?: string,
    ): Promise<{ ok: boolean; certificateCode?: string; error?: string }> => {
      const courseDbId = platform.getCourseDbId(courseSlug);
      if (!courseDbId) {
        return { ok: false, error: 'Course not found in database.' };
      }
      const res = await studentRequestCertificate({
        courseId: courseDbId,
        preferredNameAr,
        preferredNameEn,
      });
      if (res.ok) {
        await refreshCertificates();
      }
      return res;
    },
    [platform, refreshCertificates],
  );

  useEffect(() => {
    if (!isStudentUser) return;
    void refreshCommunicationHub();
    void refreshCertificates();
  }, [isStudentUser, refreshCertificates, refreshCommunicationHub]);

  const startConversationWithInstructor = useCallback(
    async (
      courseId: string,
      instructorUserId: string,
    ): Promise<{ conversationId: string | null; error?: string }> => {
      const { data, error } = await rpcCreateOrGetConversation(courseId, instructorUserId);
      if (error || !data) {
        return { conversationId: null, error: error?.message ?? 'Failed to start conversation.' };
      }
      await refreshCommunicationHub();
      return { conversationId: String(data) };
    },
    [refreshCommunicationHub],
  );

  const addPost = useCallback(
    (courseSlug: string, content: string) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      const tempId = `post-${Date.now()}`;
      const newPost: CommunityPostItem = {
        id: tempId,
        courseSlug,
        authorName: profile.fullName,
        authorRole: 'student',
        initials: profile.initials,
        content: { ar: trimmed, en: trimmed },
        timeLabel: { ar: 'الآن', en: 'Just now' },
        likes: 0,
        likedByMe: false,
        replies: [],
      };
      setPosts((prev) => [newPost, ...prev]);
      const courseDbId = platform.getCourseDbId(courseSlug);
      if (user && courseDbId) {
        void dbCreateCommunityPost({
          courseId: courseDbId,
          authorId: user.id,
          content: trimmed,
        }).then(({ data, error }) => {
          if (error) {
            setPosts((prev) => prev.filter((p) => p.id !== tempId));
            return;
          }
          if (data?.id) {
            setPosts((prev) => prev.map((p) => (p.id === tempId ? { ...p, id: data.id } : p)));
          }
          void refreshCommunicationHub();
        });
      }
    },
    [platform, profile, refreshCommunicationHub, user],
  );

  const addReply = useCallback(
    (postId: string, content: string) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      const targetPost = posts.find((p) => p.id === postId);
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? {
              ...post,
              replies: [
                ...post.replies,
                {
                  id: `reply-${Date.now()}`,
                  authorName: profile.fullName,
                  authorRole: 'student',
                  initials: profile.initials,
                  content: { ar: trimmed, en: trimmed },
                  timeLabel: { ar: 'الآن', en: 'Just now' },
                },
              ],
            }
            : post,
        ),
      );
      const courseDbId = targetPost ? platform.getCourseDbId(targetPost.courseSlug) : undefined;
      if (user && isUuid(postId) && courseDbId) {
        void dbCreateCommunityComment({
          postId,
          courseId: courseDbId,
          authorId: user.id,
          content: trimmed,
        }).then(() => refreshCommunicationHub());
      }
    },
    [platform, posts, profile, refreshCommunicationHub, user],
  );

  const toggleLikePost = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        const nextLiked = !post.likedByMe;
        return {
          ...post,
          likedByMe: nextLiked,
          likes: nextLiked ? post.likes + 1 : Math.max(0, post.likes - 1),
        };
      }),
    );
  }, []);

  const sendMessage = useCallback(
    (conversationId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? {
              ...conv,
              unreadCount: 0,
              messages: [
                ...conv.messages,
                {
                  id: `msg-${Date.now()}`,
                  sender: 'student',
                  content: { ar: trimmed, en: trimmed },
                  timeLabel: { ar: 'الآن', en: 'Just now' },
                },
              ],
            }
            : conv,
        ),
      );
      if (user && isUuid(conversationId)) {
        void dbSendMessage(conversationId, user.id, trimmed).then(() => refreshCommunicationHub());
      }
    },
    [refreshCommunicationHub, user],
  );

  const markConversationRead = useCallback(
    (conversationId: string) => {
      setConversations((prev) =>
        prev.map((conv) => (conv.id === conversationId ? { ...conv, unreadCount: 0 } : conv)),
      );
      if (user && isUuid(conversationId)) {
        void dbMarkConversationRead(conversationId, user.id);
      }
    },
    [user],
  );

  const updateNotificationPref = useCallback(
    (key: keyof StudentNotificationPreferences, value: boolean) => {
      setNotificationPrefs((prev) => ({ ...prev, [key]: value }));
      if (user) {
        const keyMap: Record<keyof StudentNotificationPreferences, string> = {
          newLessons: 'new_lessons',
          instructorAnnouncements: 'instructor_announcements',
          communityReplies: 'community_replies',
          directMessages: 'direct_messages',
          weeklySummary: 'weekly_summary',
        };
        const dbCol = keyMap[key];
        if (dbCol) {
          void dbUpsertNotificationPreferences(user.id, { [dbCol]: value });
        }
      }
    },
    [user],
  );

  const value = useMemo<StudentDemoContextValue>(
    () => ({
      isDemoActive,
      enterDemoMode,
      exitDemoMode,
      resetDemoData,
      profile,
      updateProfile,
      enrolledCourses: activeEnrolledCourses,
      enrollmentRequests: platform.enrollmentRequests,
      myDisputes: platform.enrollmentDisputes,
      submitDispute: platform.submitEnrollmentDispute,
      getCourseAvailability: platform.getCourseAvailabilityForDemoStudent,
      getLatestRequestForCourse,
      requestEnrollment: platform.submitDemoStudentEnrollmentRequest,
      toggleLessonComplete,
      isLessonUnlocked,
      getCourseProgress,
      lessonNotes,
      saveLessonNote,
      playbackPositions,
      savePlaybackPosition,
      watchProgressByLesson,
      saveWatchProgress,
      communities,
      refreshCommunicationHub,
      posts,
      addPost,
      addReply,
      toggleLikePost,
      conversations,
      messagingContacts,
      startConversationWithInstructor,
      sendMessage,
      markConversationRead,
      notifications: platform.studentNotifications,
      markNotificationRead: platform.markStudentNotificationRead,
      markAllNotificationsRead: platform.markAllStudentNotificationsRead,
      certificates,
      liveCertificates,
      requestCourseCertificate,
      refreshCertificates,
      notificationPrefs,
      updateNotificationPref,
    }),
    [
      isDemoActive,
      enterDemoMode,
      exitDemoMode,
      resetDemoData,
      profile,
      updateProfile,
      activeEnrolledCourses,
      platform.enrollmentRequests,
      platform.enrollmentDisputes,
      platform.submitEnrollmentDispute,
      platform.getCourseAvailabilityForDemoStudent,
      platform.submitDemoStudentEnrollmentRequest,
      platform.studentNotifications,
      platform.markStudentNotificationRead,
      platform.markAllStudentNotificationsRead,
      getLatestRequestForCourse,
      toggleLessonComplete,
      isLessonUnlocked,
      getCourseProgress,
      lessonNotes,
      saveLessonNote,
      playbackPositions,
      savePlaybackPosition,
      watchProgressByLesson,
      saveWatchProgress,
      communities,
      refreshCommunicationHub,
      posts,
      addPost,
      addReply,
      toggleLikePost,
      conversations,
      messagingContacts,
      startConversationWithInstructor,
      sendMessage,
      markConversationRead,
      certificates,
      liveCertificates,
      requestCourseCertificate,
      refreshCertificates,
      notificationPrefs,
      updateNotificationPref,
    ],
  );

  return <StudentDemoContext.Provider value={value}>{children}</StudentDemoContext.Provider>;
}

export function useStudentDemo(): StudentDemoContextValue {
  const ctx = useContext(StudentDemoContext);
  if (!ctx) {
    throw new Error('useStudentDemo must be used within StudentDemoProvider');
  }
  return ctx;
}
