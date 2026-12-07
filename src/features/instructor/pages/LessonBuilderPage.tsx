import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  FolderSearch,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { YouTubeVideoPreview } from '../../../components/shared/YouTubeVideoPreview';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
} from '../../../components/ui';
import type { LessonResourceItem, LessonResourceType, LessonType } from '../../../data/mock/admin';
import type { VideoProviderType } from '../../../data/mock/instructor';
import {
  instructorLogContentChange,
  instructorPublishLessonChange,
} from '../../../services/contentModerationService';
import {
  deleteLessonResourceFromDb,
  uploadAndAttachLessonResource,
} from '../../../services/courseWorkflowService';
import {
  getSignedResourceUrl,
  isUuid,
  updateLessonPosterAndRef,
  uploadLessonPosterFile,
} from '../../../services/lmsService';
import { parseYouTubeUrl } from '../../../utils/youtube';
import {
  detectVideoDurationSeconds,
  formatDurationClock,
  formatDurationLabel,
  getLessonDurationSeconds,
  splitMinutesAndSeconds,
} from '../../../utils/videoDuration';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { LessonStatusBadge } from '../components/LessonStatusBadge';
import { useInstructorDemo } from '../context/InstructorDemoContext';

const PROVIDERS: VideoProviderType[] = [
  'youtube_unlisted',
  'cloudflare_stream',
  'vimeo',
  'custom_hls',
];

export function LessonBuilderPage() {
  const { courseId = '', lessonId = '' } = useParams();
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const { getCourseDbId, refreshLiveCatalog } = usePlatformDemo();
  const { getAssignedCourse, isInstructorDisabled, saveLessonChanges, requireLessonApproval } =
    useInstructorDemo();
  const isAr = locale === 'ar';

  const course = getAssignedCourse(courseId);
  const foundLesson = course?.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId);

  // If a pending/draft revision exists, load it into the editor while preserving the live published lesson!
  const editorSource = foundLesson?.pendingRevision ?? foundLesson;

  const normalizeEditorProvider = (raw?: string): VideoProviderType => {
    if (!raw || raw === 'youtube' || raw === 'youtube_unlisted') return 'youtube_unlisted';
    if (raw === 'cloudflare_stream' || raw === 'vimeo' || raw === 'custom_hls') return raw;
    return 'youtube_unlisted';
  };

  const [title, setTitle] = useState(editorSource?.title[locale] ?? '');
  const [shortDesc, setShortDesc] = useState(editorSource?.shortDescription?.[locale] ?? '');
  const [desc, setDesc] = useState(editorSource?.description[locale] ?? '');
  const [lessonType, setLessonType] = useState<LessonType>(editorSource?.lessonType ?? 'video');
  const [provider, setProvider] = useState<VideoProviderType>(
    normalizeEditorProvider(editorSource?.videoProvider),
  );
  const [youtubeUrl, setYoutubeUrl] = useState(editorSource?.videoUrl ?? '');
  const [sourceId, setSourceId] = useState(editorSource?.videoSourceId ?? '');
  const [posterPath, setPosterPath] = useState<string>(editorSource?.posterUrl ?? '');
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string | null>(null);
  const [uploadingPoster, setUploadingPoster] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);
  const initialSplit = splitMinutesAndSeconds(
    editorSource ? getLessonDurationSeconds(editorSource) : 15 * 60,
  );
  const [durationMins, setDurationMins] = useState(String(initialSplit.minutes));
  const [durationSecs, setDurationSecs] = useState(String(initialSplit.seconds));
  const [durationDetectState, setDurationDetectState] = useState<
    'idle' | 'detecting' | 'detected' | 'failed'
  >('idle');
  const [detectedSeconds, setDetectedSeconds] = useState<number | null>(null);
  const probeAbortRef = useRef<AbortController | null>(null);
  const initialVideoKeyRef = useRef<string>(
    `${normalizeEditorProvider(editorSource?.videoProvider)}|${(editorSource?.videoUrl ?? '').trim()}|${(editorSource?.videoSourceId ?? '').trim()}`,
  );
  const [materials, setMaterials] = useState(editorSource?.materialsNote[locale] ?? '');
  const [isPreview, setIsPreview] = useState(Boolean(editorSource?.isPreview));
  const [resources, setResources] = useState<LessonResourceItem[]>(
    editorSource?.lessonResources ?? [],
  );

  // New resource draft inputs (supports both real private Storage file upload & external links)
  const [resTitle, setResTitle] = useState('');
  const [resDesc, setResDesc] = useState('');
  const [resType, setResType] = useState<LessonResourceType>('pdf');
  const [resFile, setResFile] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingRes, setUploadingRes] = useState(false);
  const [resourceError, setResourceError] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [savingToDb, setSavingToDb] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Hydrate full form ONLY when switching lessons or locale (never wipe unsaved edits on resource upload)
  useEffect(() => {
    if (!editorSource) return;
    setTitle(editorSource.title[locale] ?? '');
    setShortDesc(editorSource.shortDescription?.[locale] ?? '');
    setDesc(editorSource.description[locale] ?? '');
    setLessonType(editorSource.lessonType ?? 'video');
    setProvider(normalizeEditorProvider(editorSource.videoProvider));
    setYoutubeUrl(editorSource.videoUrl ?? '');
    setSourceId(editorSource.videoSourceId ?? '');
    setPosterPath(editorSource.posterUrl ?? '');
    const hydratedSplit = splitMinutesAndSeconds(getLessonDurationSeconds(editorSource));
    setDurationMins(String(hydratedSplit.minutes));
    setDurationSecs(String(hydratedSplit.seconds));
    setDurationDetectState('idle');
    setDetectedSeconds(null);
    initialVideoKeyRef.current = `${normalizeEditorProvider(editorSource.videoProvider)}|${(editorSource.videoUrl ?? '').trim()}|${(editorSource.videoSourceId ?? '').trim()}`;
    setMaterials(editorSource.materialsNote[locale] ?? '');
    setIsPreview(Boolean(editorSource.isPreview));
    setResources(editorSource.lessonResources ?? []);
}, [foundLesson?.id, locale]); // eslint-disable-line react-hooks/exhaustive-deps

// Keep attached resources synced after uploads/deletes without wiping unsaved video/text fields
useEffect(() => {
  if (editorSource?.lessonResources) {
    setResources(editorSource.lessonResources);
  }
}, [editorSource?.lessonResources]);

useEffect(() => {
  let active = true;
  const raw = posterPath.trim();
  if (!raw) {
    setPosterPreviewUrl(null);
    return;
  }
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
    setPosterPreviewUrl(raw);
    return;
  }
  void getSignedResourceUrl(raw, 3600).then(({ url }) => {
    if (active) setPosterPreviewUrl(url ?? null);
  });
  return () => {
    active = false;
  };
}, [posterPath]);

const ytParsed = youtubeUrl.trim() ? parseYouTubeUrl(youtubeUrl) : null;
const effectiveVideoId =
  provider === 'youtube_unlisted' && ytParsed?.ok ? ytParsed.videoId : sourceId;

const parsedMins = Math.max(0, Number.parseInt(durationMins, 10) || 0);
const parsedSecs = Math.min(59, Math.max(0, Number.parseInt(durationSecs, 10) || 0));
const totalDurationSeconds = parsedMins * 60 + parsedSecs;

const runDurationProbe = useCallback(
  async (targetProvider: VideoProviderType, targetUrl: string, targetId: string) => {
    probeAbortRef.current?.abort();
    const controller = new AbortController();
    probeAbortRef.current = controller;
    setDurationDetectState('detecting');

    const seconds = await detectVideoDurationSeconds({
      provider: targetProvider,
      url: targetUrl,
      videoId: targetId,
      signal: controller.signal,
    });

    if (controller.signal.aborted) return;

    if (seconds && seconds > 0) {
      const split = splitMinutesAndSeconds(seconds);
      setDurationMins(String(split.minutes));
      setDurationSecs(String(split.seconds));
      setDetectedSeconds(seconds);
      setDurationDetectState('detected');
      setHasUnsaved(true);
    } else {
      setDurationDetectState('failed');
    }
  },
  [],
);

// Automatically probe exact video duration whenever the instructor pastes or changes the video URL/ID
useEffect(() => {
  if (!foundLesson || lessonType === 'reading') return;
  const trimmedUrl = youtubeUrl.trim();
  const trimmedId = effectiveVideoId.trim();
  const currentKey = `${provider}|${trimmedUrl}|${trimmedId}`;

  // Skip auto-probing on initial hydration if the video hasn't changed yet
  if (currentKey === initialVideoKeyRef.current) return;

  const hasValidTarget =
    (provider === 'youtube_unlisted' && (Boolean(ytParsed?.ok) || /^[A-Za-z0-9_-]{11}$/.test(trimmedId))) ||
    (provider === 'vimeo' && (/vimeo\.com\/\d+/i.test(trimmedUrl) || /^\d+$/.test(trimmedId))) ||
    (provider !== 'youtube_unlisted' && /^https?:\/\//i.test(trimmedUrl || trimmedId));

  if (!hasValidTarget) {
    setDurationDetectState('idle');
    setDetectedSeconds(null);
    return;
  }

  initialVideoKeyRef.current = currentKey;
  const debounceTimer = window.setTimeout(() => {
    void runDurationProbe(provider, trimmedUrl, trimmedId);
  }, 450);

  return () => {
    window.clearTimeout(debounceTimer);
  };
}, [effectiveVideoId, foundLesson, lessonType, provider, runDurationProbe, youtubeUrl, ytParsed?.ok]);

useEffect(() => {
  return () => {
    probeAbortRef.current?.abort();
  };
}, []);

if (isInstructorDisabled) {
  return (
    <Alert variant="error" title={t('instructor.selfService.revokedTitle')}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <ShieldAlert size={16} aria-hidden="true" />
        {t('instructor.selfService.revokedBody')}
      </span>
    </Alert>
  );
}

if (!course || !foundLesson) {
  return (
    <EmptyState
      icon={<FolderSearch size={24} />}
      title={t('instructor.courses.notAssignedTitle')}
      description={t('instructor.courses.notAssignedDesc')}
      action={
        <Link to="/instructor/courses" className="ui-btn ui-btn--primary ui-btn--md">
          {t('instructor.courses.backToCourses')}
        </Link>
      }
    />
  );
}

const handleYoutubeUrlChange = (val: string) => {
  setYoutubeUrl(val);
  setHasUnsaved(true);
  setValidationError(null);
  const parsed = parseYouTubeUrl(val);
  if (parsed.ok) {
    setSourceId(parsed.videoId);
  }
};

const handleAddResource = async () => {
  setResourceError(null);
  const titleVal = resTitle.trim() || selectedFile?.name || '';
  if (!titleVal) return;

  const courseDbId = getCourseDbId(course.slug);
  if (user && courseDbId) {
    setUploadingRes(true);
    const { item, error: upErr } = await uploadAndAttachLessonResource({
      courseId: courseDbId,
      lessonId: foundLesson.id,
      title: titleVal,
      description: resDesc.trim(),
      resourceType: resType,
      file: resType !== 'link' ? (selectedFile ?? undefined) : undefined,
      externalUrl: resType === 'link' || !selectedFile ? resFile.trim() : undefined,
      sortOrder: resources.length,
    });
    setUploadingRes(false);
    if (upErr || !item) {
      setResourceError(upErr || (isAr ? 'تعذر رفع المرفق.' : 'Failed to upload resource.'));
      return;
    }
    setResources((prev) => [...prev, item]);
    setResTitle('');
    setResDesc('');
    setResFile('');
    setSelectedFile(null);
    if (course.status === 'published') {
      void instructorLogContentChange({
        courseId: courseDbId,
        actionType: 'resource_added',
        lessonId: foundLesson.id,
        resourceId: item.id,
        newValue: { title: item.title.en, type: item.type, path: item.fileNameOrUrl },
      });
    }
    await refreshLiveCatalog();
    return;
  }

  if (!resFile.trim()) return;
  const item: LessonResourceItem = {
    id: `lres-${Date.now()}`,
    title: { ar: titleVal, en: titleVal },
    description: { ar: resDesc.trim(), en: resDesc.trim() },
    type: resType,
    fileNameOrUrl: resFile.trim(),
    status: 'attached_demo',
  };
  setResources((prev) => [...prev, item]);
  setResTitle('');
  setResDesc('');
  setResFile('');
  setHasUnsaved(true);
};

const moveResource = (idx: number, dir: 'up' | 'down') => {
  const target = dir === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= resources.length) return;
  const next = [...resources];
  const [moved] = next.splice(idx, 1);
  next.splice(target, 0, moved);
  setResources(next);
  setHasUnsaved(true);
};

const persist = async (mode: 'save_draft' | 'publish_or_submit') => {
  if (!title.trim()) {
    setValidationError(t('instructor.selfService.lessonEditor.titleRequired'));
    return;
  }

  // Validate YouTube URL when provided
  if (provider === 'youtube_unlisted' && youtubeUrl.trim()) {
    const check = parseYouTubeUrl(youtubeUrl);
    if (!check.ok) {
      setValidationError(t(`instructor.selfService.lessonEditor.youtubeErrors.${check.errorKey}`));
      return;
    }
  }

  const nextTitle = { ...foundLesson.title, [locale]: title.trim() };
  const nextShort = { ar: shortDesc.trim(), en: shortDesc.trim() };
  const nextDesc = { ...foundLesson.description, [locale]: desc.trim() };
  const nextMaterials = { ...foundLesson.materialsNote, [locale]: materials.trim() };
  const nextVideoUrl = youtubeUrl.trim() || null;
  const nextVideoSourceId =
    provider === 'youtube_unlisted' && !youtubeUrl.trim()
      ? sourceId.trim()
      : effectiveVideoId.trim();

  const effectiveDurationSeconds = Math.max(1, totalDurationSeconds || 15 * 60);
  const effectiveDurationMinutes = Math.max(1, Math.ceil(effectiveDurationSeconds / 60));

  // Real Supabase persistence + instant post-publication publishing + Admin notification + audit trail
  if (user && isUuid(foundLesson.id)) {
    setSavingToDb(true);
    setValidationError(null);
    setFeedback(null);
    const rpcRes = await instructorPublishLessonChange({
      lessonId: foundLesson.id,
      titleAr: nextTitle.ar,
      titleEn: nextTitle.en,
      shortDescAr: nextShort.ar,
      shortDescEn: nextShort.en,
      descAr: nextDesc.ar,
      descEn: nextDesc.en,
      lessonType,
      videoProvider: provider,
      videoUrl: nextVideoUrl,
      videoSourceId: nextVideoSourceId,
      durationMinutes: effectiveDurationMinutes,
      durationSeconds: effectiveDurationSeconds,
      materialsNoteAr: nextMaterials.ar,
      materialsNoteEn: nextMaterials.en,
      isPreview,
      publishImmediately: mode === 'publish_or_submit',
    });
    setSavingToDb(false);
    if (!rpcRes.ok) {
      setValidationError(rpcRes.error || (isAr ? 'تعذر حفظ تعديلات الدرس.' : 'Failed to save lesson changes.'));
      return;
    }
    // Persist optional poster_url and normalized video_ref (Migration 0017)
    await updateLessonPosterAndRef(
      foundLesson.id,
      posterPath.trim() || null,
      nextVideoSourceId || nextVideoUrl || null,
    );
    setHasUnsaved(false);
    await refreshLiveCatalog();
    if (rpcRes.isStillHidden || rpcRes.actionType === 'instructor_correction_submitted') {
      setFeedback(
        isAr
          ? 'تم حفظ التصحيح وإرساله لمراجعة الإدارة العليا. سيبقى المحتوى مخفيًا حتى تستعيده الإدارة.'
          : 'Correction saved and submitted for Super Admin review. Content remains hidden until Admin restores it.',
      );
    } else if (mode === 'publish_or_submit' && course.status === 'published') {
      setFeedback(
        isAr
          ? 'تم حفظ التعديلات ونشرها فورًا للطلاب وإرسال إشعار للإدارة العليا.'
          : 'Changes saved and published immediately to enrolled students. Super Admin has been notified.',
      );
    } else {
      setFeedback(
        mode === 'publish_or_submit'
          ? t('instructor.lessons.publishedToast')
          : t('instructor.lessons.savedDraftToast'),
      );
    }
    return;
  }

  const res = saveLessonChanges(
    course.slug,
    foundLesson.id,
    {
      title: nextTitle,
      shortDescription: nextShort,
      description: nextDesc,
      durationMinutes: effectiveDurationMinutes,
      durationSeconds: effectiveDurationSeconds,
      lessonType,
      videoProvider: provider,
      videoUrl: nextVideoUrl ?? undefined,
      videoSourceId: nextVideoSourceId,
      materialsNote: nextMaterials,
      lessonResources: resources,
      isPreview,
    },
    mode,
  );

  if (!res) return;
  setValidationError(null);
  setHasUnsaved(false);

  if (res.isRevision) {
    setFeedback(
      res.status === 'pending_approval'
        ? t('instructor.selfService.lessonEditor.revisionSubmittedToast')
        : t('instructor.selfService.lessonEditor.revisionSavedToast'),
    );
  } else {
    setFeedback(
      res.status === 'pending_approval'
        ? t('admin.sharedNotice.lessonSubmittedForApproval')
        : res.status === 'published'
          ? t('instructor.lessons.publishedToast')
          : t('instructor.lessons.savedDraftToast'),
    );
  }
};

return (
  <div className="details-stack">
    <StudentPageHeader
      title={t('instructor.lessons.builderTitle')}
      subtitle={course.title[locale]}
      breadcrumbs={[
        { label: t('instructor.nav.courses'), to: '/instructor/courses' },
        { label: course.title[locale], to: `/instructor/courses/${course.slug}/curriculum` },
        { label: foundLesson.title[locale] },
      ]}
      action={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {hasUnsaved ? (
            <Badge variant="warning">{t('instructor.selfService.lessonEditor.unsavedChanges')}</Badge>
          ) : null}
          {foundLesson.pendingRevision ? (
            <Badge variant="brand">
              {foundLesson.pendingRevision.status === 'pending_approval'
                ? t('instructor.selfService.curriculum.pendingRevisionBadge')
                : t('instructor.selfService.curriculum.draftRevisionBadge')}
            </Badge>
          ) : null}
          <LessonStatusBadge status={foundLesson.status} />
        </div>
      }
    />

    {course.suspended ? (
      <Alert variant="error" title={t('instructor.selfService.suspendedTitle')}>
        {t('instructor.selfService.suspendedBody')}
      </Alert>
    ) : null}

    {(foundLesson.isHiddenByAdmin ||
      foundLesson.isVideoHiddenByAdmin ||
      foundLesson.adminModerationStatus === 'correction_requested' ||
      foundLesson.adminModerationStatus === 'correction_submitted') ? (
      <Alert
        variant={foundLesson.adminModerationStatus === 'correction_submitted' ? 'info' : 'error'}
        title={
          foundLesson.adminModerationStatus === 'correction_submitted'
            ? isAr
              ? 'تم إرسال التصحيح — بانتظار استعادة الإدارة'
              : 'Correction Submitted — Awaiting Admin Restoration'
            : foundLesson.isHiddenByAdmin
              ? isAr
                ? 'هذا الدرس مخفي حاليًا بواسطة الإدارة العليا'
                : 'Lesson Hidden by Super Admin'
              : foundLesson.isVideoHiddenByAdmin
                ? isAr
                  ? 'فيديو هذا الدرس مخفي حاليًا بواسطة الإدارة العليا'
                  : 'Lesson Video Hidden by Super Admin'
                : isAr
                  ? 'مطلوب تصحيح محتوى من الإدارة العليا'
                  : 'Admin Requested Content Correction'
        }
      >
        <div>
          {foundLesson.adminModerationReason
            ? `${isAr ? 'السبب:' : 'Reason:'} ${foundLesson.adminModerationReason}`
            : isAr
              ? 'يرجى تعديل المحتوى وحفظ التصحيح ليراجعه المشرف العام ويعيد نشره.'
              : 'Please update the content and submit your correction for Super Admin review and restoration.'}
        </div>
      </Alert>
    ) : course.status === 'published' ? (
      <Alert
        variant="info"
        title={isAr ? 'النشر الفوري مفعّل للدورات المنشورة' : 'Instant Publishing Active'}
      >
        {isAr
          ? 'أي تعديل تحفظه وتنشره على هذا الدرس سيظهر فورًا للطلاب المسجلين مع إرسال إشعار تلقائي للإدارة العليا.'
          : 'Saved and published updates appear immediately to enrolled students, and Super Admin receives an automatic review notification.'}
      </Alert>
    ) : null}

    {foundLesson.rejectionReason ? (
      <Alert variant="error" title={t('admin.statuses.rejected')}>
        {foundLesson.rejectionReason[locale]}
      </Alert>
    ) : null}

    {foundLesson.pendingRevision?.rejectionReason ? (
      <Alert variant="error" title={t('instructor.selfService.curriculum.rejectedRevisionBadge')}>
        {foundLesson.pendingRevision.rejectionReason[locale]}
      </Alert>
    ) : null}

    <Card className="details-stack" style={{ gap: 16 }}>
      <div className="grid-2">
        <Input
          label={t('instructor.lessons.lessonTitle')}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setHasUnsaved(true);
          }}
        />
        <Select
          label={t('instructor.selfService.curriculum.lessonType')}
          value={lessonType}
          onChange={(e) => {
            setLessonType(e.target.value as LessonType);
            setHasUnsaved(true);
          }}
        >
          <option value="video">{t('instructor.selfService.curriculum.lessonTypes.video')}</option>
          <option value="reading">{t('instructor.selfService.curriculum.lessonTypes.reading')}</option>
          <option value="practice">{t('instructor.selfService.curriculum.lessonTypes.practice')}</option>
          <option value="mixed">{t('instructor.selfService.curriculum.lessonTypes.mixed')}</option>
        </Select>
      </div>

      <Input
        label={t('instructor.selfService.lessonEditor.shortDescLabel')}
        value={shortDesc}
        onChange={(e) => {
          setShortDesc(e.target.value);
          setHasUnsaved(true);
        }}
      />

      <Textarea
        label={t('instructor.lessons.lessonDesc')}
        rows={3}
        value={desc}
        onChange={(e) => {
          setDesc(e.target.value);
          setHasUnsaved(true);
        }}
      />

      <div className="grid-3">
        <Select
          label={t('instructor.lessons.videoProvider')}
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value as VideoProviderType);
            setHasUnsaved(true);
          }}
        >
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {t(`instructor.lessons.providers.${p}`)}
            </option>
          ))}
        </Select>

        <Input
          label={t('instructor.lessons.videoSourceId')}
          value={sourceId}
          onChange={(e) => {
            setSourceId(e.target.value);
            setHasUnsaved(true);
          }}
        />

        <div className="ui-field">
          <span className="ui-field__label">
            {isAr ? 'مدة الدرس (دقائق : ثواني)' : 'Lesson Duration (Min : Sec)'}
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="number"
              min={0}
              aria-label={isAr ? 'عدد الدقائق' : 'Duration minutes'}
              className="ui-field__control"
              style={{ width: '50%' }}
              value={durationMins}
              onChange={(e) => {
                setDurationMins(e.target.value);
                setDurationDetectState('idle');
                setHasUnsaved(true);
              }}
              placeholder={isAr ? 'دقائق' : 'Min'}
            />
            <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>:</span>
            <input
              type="number"
              min={0}
              max={59}
              aria-label={isAr ? 'عدد الثواني' : 'Duration seconds'}
              className="ui-field__control"
              style={{ width: '50%' }}
              value={durationSecs}
              onChange={(e) => {
                const raw = Number.parseInt(e.target.value, 10);
                if (Number.isNaN(raw)) {
                  setDurationSecs('0');
                } else {
                  setDurationSecs(String(Math.min(59, Math.max(0, raw))));
                }
                setDurationDetectState('idle');
                setHasUnsaved(true);
              }}
              placeholder={isAr ? 'ثواني' : 'Sec'}
            />
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              marginBlockStart: 6,
            }}
          >
            <span
              className="text-caption ltr-inline"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                color:
                  durationDetectState === 'detected'
                    ? 'var(--brand-teal)'
                    : durationDetectState === 'failed'
                      ? 'var(--brand-orange)'
                      : 'var(--text-secondary)',
                fontWeight: durationDetectState === 'detected' ? 700 : 500,
              }}
            >
              {durationDetectState === 'detecting' ? (
                <>
                  <Loader2
                    size={13}
                    style={{ animation: 'ui-spin 1s linear infinite' }}
                    aria-hidden="true"
                  />
                  {isAr ? 'جارٍ حساب مدة الفيديو تلقائيًا...' : 'Detecting video duration...'}
                </>
              ) : durationDetectState === 'detected' && detectedSeconds ? (
                <>
                  <Sparkles size={13} aria-hidden="true" />
                  {isAr
                    ? `تم الحساب تلقائيًا: ${formatDurationLabel(detectedSeconds, 'ar')} (${formatDurationClock(detectedSeconds)})`
                    : `Auto-detected: ${formatDurationLabel(detectedSeconds, 'en')} (${formatDurationClock(detectedSeconds)})`}
                </>
              ) : durationDetectState === 'failed' ? (
                isAr
                  ? 'تعذر قراءة المدة تلقائيًا — يمكنك إدخالها يدويًا'
                  : 'Could not auto-detect — enter duration manually'
              ) : (
                <>
                  <Clock size={13} aria-hidden="true" />
                  {totalDurationSeconds > 0
                    ? `${formatDurationLabel(totalDurationSeconds, locale)} (${formatDurationClock(totalDurationSeconds)})`
                    : isAr
                      ? 'تُحسب تلقائيًا عند إضافة رابط الفيديو'
                      : 'Auto-calculated when you add a video link'}
                </>
              )}
            </span>

            {lessonType !== 'reading' && (youtubeUrl.trim() || effectiveVideoId.trim()) ? (
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                disabled={durationDetectState === 'detecting'}
                onClick={() => {
                  void runDurationProbe(provider, youtubeUrl.trim(), effectiveVideoId.trim());
                }}
              >
                <RefreshCw size={12} aria-hidden="true" />{' '}
                {isAr ? 'قياس المدة تلقائيًا' : 'Detect Duration'}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {lessonType !== 'reading' && provider === 'youtube_unlisted' ? (
        <div className="details-stack" style={{ gap: 10 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 280px' }}>
              <Input
                label={t('instructor.selfService.lessonEditor.youtubeUrlLabel')}
                placeholder={t('instructor.selfService.lessonEditor.youtubeUrlPlaceholder')}
                value={youtubeUrl}
                onChange={(e) => handleYoutubeUrlChange(e.target.value)}
                error={
                  ytParsed && !ytParsed.ok
                    ? t(`instructor.selfService.lessonEditor.youtubeErrors.${ytParsed.errorKey}`)
                    : undefined
                }
              />
            </div>
            {youtubeUrl.trim() || sourceId.trim() ? (
              <Button
                type="button"
                size="sm"
                variant="tertiary"
                onClick={() => {
                  setYoutubeUrl('');
                  setSourceId('');
                  setHasUnsaved(true);
                }}
              >
                <Trash2 size={14} aria-hidden="true" />{' '}
                {isAr ? 'إزالة الفيديو' : 'Remove Video'}
              </Button>
            ) : null}
          </div>
          {ytParsed?.ok ? (
            <YouTubeVideoPreview
              videoId={ytParsed.videoId}
              title={title || foundLesson.title[locale]}
              showThumbnail
              showSecurityNote
            />
          ) : null}

          <Alert
            variant="info"
            title={
              isAr
                ? 'إعدادات يوتيوب المطلوبة لحماية تجربة الطالب'
                : 'Required YouTube Video Settings'
            }
          >
            {isAr
              ? 'يرجى ضبط خصوصية الفيديو على YouTube إلى "غير مدرج (Unlisted)" وتفعيل خيار "السماح بالتضمين (Allow embedding)" حتى يعمل داخل مشغل أكاديمية أثر.'
              : 'Set your YouTube video visibility to Unlisted and enable "Allow embedding" so students can watch seamlessly inside ATHAR PLAYER.'}
          </Alert>

          {/* Optional 16:9 Lesson Poster Upload (Private Supabase Storage) */}
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--surface-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div className="text-small" style={{ fontWeight: 700 }}>
                  {isAr ? 'صورة غلاف الدرس (Poster 16:9 — اختياري)' : 'Lesson Video Poster (16:9 — Optional)'}
                </div>
                <div className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                  {isAr
                    ? 'تُعرض قبل تشغيل الفيديو بدلًا من مصغّر YouTube، ويتم قصّها تلقائيًا بنسبة 16:9 ورفعها إلى Supabase Storage.'
                    : 'Displayed before playback instead of YouTube thumbnails. Automatically center-cropped to 16:9 and saved to Supabase Storage.'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <label
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  style={{ cursor: uploadingPoster ? 'wait' : 'pointer' }}
                >
                  <ImagePlus size={14} aria-hidden="true" />{' '}
                  {uploadingPoster
                    ? isAr
                      ? 'جارٍ القص والرفع...'
                      : 'Cropping & Uploading...'
                    : isAr
                      ? 'رفع صورة غلاف (16:9)'
                      : 'Upload 16:9 Poster'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingPoster}
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const courseDbId = getCourseDbId(course.slug);
                      if (!courseDbId) {
                        setPosterError(
                          isAr
                            ? 'يجب حفظ الكورس أولًا قبل رفع صورة الغلاف.'
                            : 'Course must be saved in Supabase before uploading a poster.',
                        );
                        return;
                      }
                      setUploadingPoster(true);
                      setPosterError(null);
                      const { path, error } = await uploadLessonPosterFile(courseDbId, file);
                      setUploadingPoster(false);
                      if (error || !path) {
                        setPosterError(
                          error?.message ||
                          (isAr ? 'تعذر رفع صورة الغلاف.' : 'Failed to upload lesson poster.'),
                        );
                        return;
                      }
                      setPosterPath(path);
                      setHasUnsaved(true);
                    }}
                  />
                </label>
                {posterPath ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="tertiary"
                    onClick={() => {
                      setPosterPath('');
                      setPosterPreviewUrl(null);
                      setHasUnsaved(true);
                    }}
                  >
                    <Trash2 size={14} aria-hidden="true" />{' '}
                    {isAr ? 'إزالة الغلاف' : 'Remove Poster'}
                  </Button>
                ) : null}
              </div>
            </div>

            {posterError ? <Alert variant="error" title={posterError} /> : null}

            {posterPreviewUrl ? (
              <div
                style={{
                  width: '100%',
                  maxWidth: 320,
                  aspectRatio: '16 / 9',
                  borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden',
                  border: '1px solid var(--border)',
                }}
              >
                <img
                  src={posterPreviewUrl}
                  alt={isAr ? 'معاينة غلاف الدرس' : 'Lesson poster preview'}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <Textarea
        label={t('instructor.lessons.materialsNote')}
        rows={2}
        value={materials}
        onChange={(e) => {
          setMaterials(e.target.value);
          setHasUnsaved(true);
        }}
      />

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={isPreview}
          onChange={(e) => {
            setIsPreview(e.target.checked);
            setHasUnsaved(true);
          }}
        />
        <span className="text-small">{t('instructor.lessons.isPreviewLabel')}</span>
      </label>
    </Card>

    {/* Learning Resources Manager (Real Private Supabase Storage Upload + External Links) */}
    <Card className="details-stack" style={{ gap: 12 }}>
      <h2 className="text-h3">{t('instructor.selfService.lessonEditor.resourcesTitle')}</h2>
      {resourceError ? <Alert variant="error" title={resourceError} /> : null}

      {resources.length > 0 ? (
        <div className="details-stack" style={{ gap: 8 }}>
          {resources.map((res, idx) => (
            <div
              key={res.id}
              style={{
                padding: 10,
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
                background: 'var(--surface-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <FileText size={16} style={{ color: 'var(--brand-blue)' }} aria-hidden="true" />
                <div>
                  <div className="text-small" style={{ fontWeight: 700 }}>
                    {res.title[locale]}
                  </div>
                  <div className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                    <bdi className="ltr-inline">{res.fileNameOrUrl}</bdi>
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Badge variant="neutral">
                  {t(`instructor.selfService.lessonEditor.resTypes.${res.type}`)}
                </Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={idx === 0}
                  onClick={() => moveResource(idx, 'up')}
                >
                  <ArrowUp size={13} aria-hidden="true" />
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={idx === resources.length - 1}
                  onClick={() => moveResource(idx, 'down')}
                >
                  <ArrowDown size={13} aria-hidden="true" />
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={async () => {
                    const courseDbId = getCourseDbId(course.slug);
                    await deleteLessonResourceFromDb(res.id);
                    setResources((prev) => prev.filter((r) => r.id !== res.id));
                    if (user && courseDbId && course.status === 'published') {
                      void instructorLogContentChange({
                        courseId: courseDbId,
                        actionType: 'resource_removed',
                        lessonId: foundLesson.id,
                        previousValue: { title: res.title.en, type: res.type, path: res.fileNameOrUrl },
                      });
                    }
                    await refreshLiveCatalog();
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid-3">
        <Input
          placeholder={t('instructor.selfService.lessonEditor.resTitlePlaceholder')}
          value={resTitle}
          onChange={(e) => setResTitle(e.target.value)}
        />
        <Select
          aria-label={t('instructor.selfService.lessonEditor.addResourceBtn')}
          value={resType}
          onChange={(e) => setResType(e.target.value as LessonResourceType)}
        >
          <option value="pdf">{t('instructor.selfService.lessonEditor.resTypes.pdf')}</option>
          <option value="document">{t('instructor.selfService.lessonEditor.resTypes.document')}</option>
          <option value="presentation">{t('instructor.selfService.lessonEditor.resTypes.presentation')}</option>
          <option value="spreadsheet">{t('instructor.selfService.lessonEditor.resTypes.spreadsheet')}</option>
          <option value="link">{t('instructor.selfService.lessonEditor.resTypes.link')}</option>
        </Select>
        {resType === 'link' ? (
          <Input
            placeholder="https://example.com/resource"
            dir="ltr"
            value={resFile}
            onChange={(e) => setResFile(e.target.value)}
          />
        ) : (
          <div className="ui-field">
            <input
              type="file"
              aria-label={isAr ? 'اختر ملف المرفق' : 'Choose resource file'}
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setSelectedFile(f);
                if (f && !resTitle.trim()) {
                  setResTitle(f.name.replace(/\.[^.]+$/, ''));
                }
              }}
            />
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <Input
            placeholder={t('instructor.selfService.lessonEditor.resDescPlaceholder')}
            value={resDesc}
            onChange={(e) => setResDesc(e.target.value)}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={
            uploadingRes ||
            (!resTitle.trim() && !selectedFile) ||
            (resType === 'link' ? !resFile.trim() : !selectedFile && !resFile.trim())
          }
          onClick={() => void handleAddResource()}
        >
          {selectedFile ? <Upload size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}{' '}
          {uploadingRes
            ? isAr
              ? 'جارٍ الرفع...'
              : 'Uploading...'
            : t('instructor.selfService.lessonEditor.addResourceBtn')}
        </Button>
      </div>
    </Card>

    {validationError ? <Alert variant="error" title={validationError} /> : null}
    {feedback ? <Alert variant="success" title={feedback} /> : null}

    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
      <Button variant="secondary" disabled={savingToDb} onClick={() => void persist('save_draft')}>
        <Save size={15} aria-hidden="true" /> {t('instructor.lessons.saveDraftBtn')}
      </Button>
      <Button
        variant="primary"
        disabled={Boolean(course.suspended) || savingToDb}
        onClick={() => void persist('publish_or_submit')}
      >
        <CheckCircle2 size={15} aria-hidden="true" />{' '}
        {savingToDb
          ? isAr
            ? 'جارٍ الحفظ...'
            : 'Saving...'
          : foundLesson.isHiddenByAdmin ||
            foundLesson.isVideoHiddenByAdmin ||
            foundLesson.adminModerationStatus === 'correction_requested'
            ? isAr
              ? 'إرسال التصحيح لمراجعة الإدارة'
              : 'Submit Correction for Admin Review'
            : course.status === 'published'
              ? isAr
                ? 'حفظ ونشر فوري'
                : 'Save & Publish Immediately'
              : requireLessonApproval
                ? t('instructor.selfService.lessonEditor.submitForApprovalBtn')
                : t('instructor.selfService.lessonEditor.publishDirectBtn')}
      </Button>
      <Button variant="tertiary" onClick={() => setPreviewOpen(true)}>
        <Eye size={15} aria-hidden="true" /> {t('instructor.lessons.previewBtn')}
      </Button>
    </div>

    <Modal
      isOpen={previewOpen}
      onClose={() => setPreviewOpen(false)}
      title={t('instructor.lessons.previewModalTitle')}
    >
      <div className="details-stack" style={{ gap: 12 }}>
        <YouTubeVideoPreview
          videoId={effectiveVideoId}
          title={title || foundLesson.title[locale]}
          showSecurityNote
        />
        <p className="text-body">{desc}</p>
        {materials ? (
          <Alert variant="info" title={t('instructor.lessons.materialsNote')}>
            {materials}
          </Alert>
        ) : null}
      </div>
    </Modal>
  </div>
);
  }
