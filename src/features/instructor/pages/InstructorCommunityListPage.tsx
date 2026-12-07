import { CheckCircle2, MessageSquare, PlusCircle, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Textarea } from '../../../components/ui';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorCommunityListPage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const navigate = useNavigate();
  const { assignedCourses, communities, posts, createCourseCommunity } = useInstructorDemo();

  const [createTargetSlug, setCreateTargetSlug] = useState<string | null>(null);
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [descAr, setDescAr] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const openCreateModal = (slug: string) => {
    const course = assignedCourses.find((c) => c.slug === slug);
    setCreateTargetSlug(slug);
    setTitleAr(course ? `مجتمع ${course.title.ar}` : '');
    setTitleEn(course ? `${course.title.en} Community` : '');
    setDescAr(
      isAr
        ? 'مساحة نقاش مخصصة لطلاب الدورة لطرح الأسئلة، مشاركة التطبيقات العملية، ومتابعة إعلانات المحاضر.'
        : 'Dedicated discussion space for enrolled students to ask questions, share exercises, and receive instructor updates.',
    );
    setCreateError(null);
  };

  const handleCreateCommunity = async (event: FormEvent) => {
    event.preventDefault();
    if (!createTargetSlug || !titleAr.trim()) return;
    setCreating(true);
    setCreateError(null);
    const res = await createCourseCommunity(
      createTargetSlug,
      titleAr.trim(),
      titleEn.trim() || titleAr.trim(),
      descAr.trim(),
      descAr.trim(),
    );
    setCreating(false);
    if (!res.ok) {
      setCreateError(
        res.error || (isAr ? 'تعذر إنشاء مجتمع الدورة.' : 'Failed to create course community.'),
      );
      return;
    }
    const slug = createTargetSlug;
    setCreateTargetSlug(null);
    navigate(`/instructor/community/${slug}`);
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('instructor.community.title')}
        subtitle={
          isAr
            ? 'أنشئ مجتمع نقاش مخصص لكل دورة مسندة إليك (صلاحية الإنشاء والإشراف حصرية للمحاضر) وتفاعل مع طلابك.'
            : 'Create and moderate a dedicated discussion community for each of your courses (instructor-only creation).'
        }
        breadcrumbs={[
          { label: t('instructor.nav.dashboard'), to: '/instructor' },
          { label: t('instructor.nav.community') },
        ]}
      />

      {assignedCourses.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={24} />}
          title={isAr ? 'لا توجد دورات مسندة بعد' : 'No Assigned Courses Yet'}
          description={
            isAr
              ? 'بعد إنشاء دورة أو إسنادها إليك يمكنك إنشاء مجتمع مخصص لطلابها من هنا.'
              : 'Once you create or are assigned a course, you can create its community here.'
          }
        />
      ) : (
        <div className="grid-2">
          {assignedCourses.map((course) => {
            const community = communities.find((c) => c.courseSlug === course.slug);
            const coursePosts = posts.filter((p) => p.courseSlug === course.slug);
            const pinnedCount = coursePosts.filter((p) => p.isPinned).length;
            const latest = coursePosts[0];

            return (
              <Card key={course.slug} interactive className="feature-card" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div
                    className={`feature-card__icon ${community ? 'feature-card__icon--teal' : ''}`}
                    aria-hidden="true"
                  >
                    <MessageSquare size={20} />
                  </div>
                  <div className="section-header__meta">
                    {community ? (
                      <>
                        <Badge variant="success">
                          <CheckCircle2 size={12} aria-hidden="true" />{' '}
                          {isAr ? 'مجتمع مفعّل' : 'Active Community'}
                        </Badge>
                        <Badge variant="neutral">
                          {t('student.community.postsCount', { count: coursePosts.length })}
                        </Badge>
                        {pinnedCount > 0 ? (
                          <Badge variant="orange">{t('student.community.pinnedBadge')}</Badge>
                        ) : null}
                      </>
                    ) : (
                      <Badge variant="warning">
                        {isAr ? 'لم يُنشأ المجتمع بعد' : 'Not Created Yet'}
                      </Badge>
                    )}
                  </div>
                </div>

                <div>
                  <h2 className="text-h3">
                    {community ? community.title[locale] : course.title[locale]}
                  </h2>
                  {community ? (
                    <div className="text-caption" style={{ color: 'var(--brand-blue)', marginBlockStart: 2 }}>
                      {course.title[locale]}
                    </div>
                  ) : null}
                </div>

                <p className="text-small">
                  {community
                    ? latest
                      ? latest.content[locale]
                      : community.description[locale] || t('student.community.noPosts')
                    : isAr
                      ? 'يمكنك إنشاء مجتمع خاص بهذه الدورة ليتمكن الطلاب المشاركون فيها من طرح الأسئلة والتفاعل معك.'
                      : 'Create a private community for this course so enrolled students can ask questions and engage with you.'}
                </p>

                <div style={{ marginBlockStart: 'auto', paddingBlockStart: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {community ? (
                    <Link
                      to={`/instructor/community/${course.slug}`}
                      className="ui-btn ui-btn--primary ui-btn--sm"
                    >
                      {t('instructor.community.openModeration')}
                    </Link>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => openCreateModal(course.slug)}
                    >
                      <PlusCircle size={15} aria-hidden="true" />{' '}
                      {isAr ? 'إنشاء مجتمع للدورة' : 'Create Course Community'}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={Boolean(createTargetSlug)}
        onClose={() => !creating && setCreateTargetSlug(null)}
        title={isAr ? 'إنشاء مجتمع جديد للدورة' : 'Create Course Community'}
      >
        <form onSubmit={(e) => void handleCreateCommunity(e)} className="details-stack" style={{ gap: 12 }}>
          <Alert variant="info" title={isAr ? 'مجتمع خاص بالطلاب المشاركين' : 'Enrolled Students Only'}>
            {isAr
              ? 'بمجرد الإنشاء سيظهر المجتمع تلقائياً لجميع الطلاب النشطين في هذه الدورة ويصلهم إشعار فوري للانضمام.'
              : 'Once created, the community becomes visible to all active enrolled students and sends them a notification.'}
          </Alert>

          <Input
            label={isAr ? 'اسم المجتمع (عربي) *' : 'Community Title (Arabic) *'}
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
            required
          />
          <Input
            label={isAr ? 'اسم المجتمع (إنجليزي)' : 'Community Title (English)'}
            value={titleEn}
            onChange={(e) => setTitleEn(e.target.value)}
          />
          <Textarea
            label={isAr ? 'وصف وقواعد المجتمع' : 'Community Description & Guidelines'}
            rows={3}
            value={descAr}
            onChange={(e) => setDescAr(e.target.value)}
          />

          {createError ? <Alert variant="error" title={createError} /> : null}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={creating}
              onClick={() => setCreateTargetSlug(null)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={creating || !titleAr.trim()}>
              <Sparkles size={14} aria-hidden="true" />{' '}
              {creating
                ? isAr
                  ? 'جارٍ الإنشاء...'
                  : 'Creating...'
                : isAr
                  ? 'إنشاء وتفعيل المجتمع'
                  : 'Create & Activate Community'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
