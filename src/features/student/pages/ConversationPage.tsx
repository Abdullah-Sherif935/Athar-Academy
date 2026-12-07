import { ArrowLeft, ArrowRight, FolderSearch, RefreshCw, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { usePlatformDemo } from '../../../app/providers/PlatformDemoContext';
import { Button, Card, EmptyState } from '../../../components/ui';
import { ConversationListItem } from '../components/ConversationListItem';
import { MessageBubble } from '../components/MessageBubble';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function ConversationPage() {
  const { conversationId = '' } = useParams();
  const { t, locale, dir } = useI18n();
  const isAr = locale === 'ar';
  const { courses, instructors } = usePlatformDemo();
  const { conversations, sendMessage, markConversationRead, refreshCommunicationHub } =
    useStudentDemo();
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
        description={t('student.messages.selectPrompt')}
        action={
          <Link to="/student/messages" className="ui-btn ui-btn--primary ui-btn--md">
            {t('student.messages.backToList')}
          </Link>
        }
      />
    );
  }

  const instructor = instructors.find((i) => i.slug === conversation.instructorSlug);
  const course = courses.find((c) => c.slug === conversation.courseSlug);
  const displayName =
    conversation.participantName?.[locale] ??
    instructor?.name[locale] ??
    t('student.messages.title');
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
          { label: t('student.nav.messages'), to: '/student/messages' },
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
            <Link to="/student/messages" className="ui-btn ui-btn--secondary ui-btn--sm">
              {dir === 'rtl' ? <ArrowRight size={15} aria-hidden="true" /> : <ArrowLeft size={15} aria-hidden="true" />}{' '}
              {t('student.messages.backToList')}
            </Link>
          </div>
        }
      />

      <div className="messages-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {conversations.map((conv) => (
            <ConversationListItem
              key={conv.id}
              conversation={conv}
              isActive={conv.id === conversation.id}
            />
          ))}
        </div>

        <Card className="details-stack" style={{ gap: 16 }}>
          <div className="chat-thread">
            {conversation.messages.length > 0 ? (
              conversation.messages.map((msg) => <MessageBubble key={msg.id} message={msg} />)
            ) : (
              <p className="text-small" style={{ color: 'var(--text-secondary)', textAlign: 'center', paddingBlock: 24 }}>
                {isAr
                  ? 'ابدأ المحادثة بكتابة رسالتك الأولى للمحاضر أدناه.'
                  : 'Start the conversation by sending your first message below.'}
              </p>
            )}
          </div>

          <form onSubmit={handleSend} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="ui-field__control"
              style={{ flex: 1, minWidth: 200 }}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t('student.messages.composerPlaceholder')}
              aria-label={t('student.messages.composerPlaceholder')}
            />
            <Button type="submit" variant="primary" size="md" disabled={!draft.trim()}>
              <Send size={15} aria-hidden="true" /> {t('student.messages.sendBtn')}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
