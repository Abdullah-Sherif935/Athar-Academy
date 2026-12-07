import { Link } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import type { InstructorConversationItem } from '../../../data/mock/instructor';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorConversationListItem({
  conversation,
  isActive = false,
}: {
  conversation: InstructorConversationItem;
  isActive?: boolean;
}) {
  const { locale } = useI18n();
  const { getStudentById, getAssignedCourse } = useInstructorDemo();
  const student = getStudentById(conversation.studentId);
  const course = getAssignedCourse(conversation.courseSlug);
  const displayName =
    conversation.participantName?.[locale] ??
    student?.fullName[locale] ??
    (locale === 'ar' ? 'طالب' : 'Student');
  const displayInitials = conversation.participantInitials ?? student?.initials ?? 'ST';
  const displayCourseTitle = conversation.courseTitle?.[locale] ?? course?.title[locale];
  const lastMsg = conversation.messages[conversation.messages.length - 1];

  return (
    <Link
      to={`/instructor/messages/${conversation.id}`}
      className={`lesson-item ${isActive ? 'lesson-item--active' : ''}`}
      style={{
        padding: 14,
        border: '1px solid var(--border)',
        background: isActive ? 'var(--brand-blue-soft)' : 'var(--surface)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
        <div
          className="instructor-avatar accent-badge--teal"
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
