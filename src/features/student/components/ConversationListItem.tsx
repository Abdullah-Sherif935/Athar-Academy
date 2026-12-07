import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import type { ConversationItem } from '../../../data/mock/student';

export function ConversationListItem({
  conversation,
  isActive = false,
}: {
  conversation: ConversationItem;
  isActive?: boolean;
}) {
  const { locale } = useI18n();
  const { courses, instructors } = usePlatformDemo();
  const instructor = instructors.find((i) => i.slug === conversation.instructorSlug);
  const course = courses.find((c) => c.slug === conversation.courseSlug);
  const displayName =
    conversation.participantName?.[locale] ??
    instructor?.name[locale] ??
    (locale === 'ar' ? 'المحاضر' : 'Instructor');
  const displayInitials = conversation.participantInitials ?? instructor?.initials ?? 'IN';
  const displayCourseTitle = conversation.courseTitle?.[locale] ?? course?.title[locale];
  const lastMsg = conversation.messages[conversation.messages.length - 1];

  return (
    <Link
      to={`/student/messages/${conversation.id}`}
      className={`lesson-item ${isActive ? 'lesson-item--active' : ''}`}
      style={{
        padding: 14,
        border: '1px solid var(--border)',
        background: isActive ? 'var(--brand-blue-soft)' : 'var(--surface)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
        <div
          className={`instructor-avatar accent-badge--${instructor?.accent ?? 'navy'}`}
          style={{ width: 42, height: 42, fontSize: '0.875rem' }}
          aria-hidden="true"
        >
          {displayInitials}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className="text-small" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
              {displayName}
            </span>
            {conversation.unreadCount > 0 ? (
              <span className="student-nav-link__badge">{conversation.unreadCount}</span>
            ) : null}
          </div>
          {displayCourseTitle ? (
            <div className="text-caption" style={{ color: 'var(--brand-blue)' }}>
              {displayCourseTitle}
            </div>
          ) : null}
          {lastMsg ? (
            <div
              className="text-caption"
              style={{
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {lastMsg.content[locale]}
            </div>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
