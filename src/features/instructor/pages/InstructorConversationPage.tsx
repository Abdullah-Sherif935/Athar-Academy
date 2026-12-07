import { ArrowLeft, ArrowRight, FolderSearch, RefreshCw, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { Button, Card, EmptyState } from '../../../components/ui';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { InstructorConversationListItem } from '../components/InstructorConversationListItem';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorConversationPage() {
  const { conversationId = '' } = useParams();
  const { t, locale, dir } = useI18n();
  const isAr = locale === 'ar';
  const {
    conversations,
    getStudentById,
    getAssignedCourse,
    sendMessage,
    markConversationRead,
    refreshCommunicationHub,
  } = useInstructorDemo();
  const [draft, setDraft] = useState('');

  const conversation = conversations.find((c) => c.id === conversationId);

  useEffect(() => {
    if (conversation && conversation.unreadCount > 0) {
      markConversationRead(conversation.id);
    }
  }, [conversation, markConversationRead]);

  if (!conversation) {
    return (
      <EmptyState
        icon={<FolderSearch size={24} />}
        title={t('student.messages.emptySearch')}
        description={t('instructor.messages.selectPrompt')}
        action={
          <Link to="/instructor/messages" className="ui-btn ui-btn--primary ui-btn--md">
            {t('instructor.messages.backToList')}
          </Link>
        }
      />
    );
  }

  const student = getStudentById(conversation.studentId);
  const course = getAssignedCourse(conversation.courseSlug);
  const displayName =
    conversation.participantName?.[locale] ??
    student?.fullName[locale] ??
    t('instructor.messages.title');
  const displayCourse = conversation.courseTitle?.[locale] ?? course?.title[locale];

  const handleSend = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    sendMessage(conversation.id, draft);
    setDraft('');
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={displayName}
        subtitle={displayCourse}
        breadcrumbs={[
          { label: t('instructor.nav.messages'), to: '/instructor/messages' },
          { label: displayName },
        ]}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void refreshCommunicationHub()}
            >
              <RefreshCw size={14} aria-hidden="true" /> {isAr ? 'تحديث' : 'Refresh'}
            </Button>
            <Link to="/instructor/messages" className="ui-btn ui-btn--secondary ui-btn--sm">
              {dir === 'rtl' ? <ArrowRight size={15} aria-hidden="true" /> : <ArrowLeft size={15} aria-hidden="true" />}{' '}
              {t('instructor.messages.backToList')}
            </Link>
          </div>
        }
      />

      <div className="messages-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {conversations.map((conv) => (
            <InstructorConversationListItem
              key={conv.id}
              conversation={conv}
              isActive={conv.id === conversation.id}
            />
          ))}
        </div>

        <Card className="details-stack" style={{ gap: 16 }}>
          <div className="chat-thread">
            {conversation.messages.length > 0 ? (
              conversation.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`message-bubble ${
                    msg.sender === 'instructor'
                      ? 'message-bubble--student'
                      : 'message-bubble--instructor'
                  }`}
                >
                  <div className="text-small" style={{ color: 'inherit', whiteSpace: 'pre-line' }}>
                    {msg.content[locale]}
                  </div>
                  <div className="message-bubble__time">{msg.timeLabel[locale]}</div>
                </div>
              ))
            ) : (
              <p className="text-small" style={{ color: 'var(--text-secondary)', textAlign: 'center', paddingBlock: 24 }}>
                {isAr
                  ? 'اكتب رسالتك الأولى للطالب أدناه لبدء المحادثة المباشرة.'
                  : 'Write your first message below to start the direct conversation.'}
              </p>
            )}
          </div>

          <form onSubmit={handleSend} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="ui-field__control"
              style={{ flex: 1, minWidth: 200 }}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('instructor.messages.composerPlaceholder')}
              aria-label={t('instructor.messages.composerPlaceholder')}
            />
            <Button type="submit" variant="primary" size="md" disabled={!draft.trim()}>
              <Send size={15} aria-hidden="true" /> {t('instructor.messages.sendBtn')}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
