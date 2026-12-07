import { Mail, Megaphone, MessageSquarePlus, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { SearchBar } from '../../../components/shared';
import { Alert, Button, Card, EmptyState } from '../../../components/ui';
import { StudentPageHeader } from '../../student/components/StudentPageHeader';
import { InstructorConversationListItem } from '../components/InstructorConversationListItem';
import { useInstructorDemo } from '../context/InstructorDemoContext';

export function InstructorMessagesPage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const navigate = useNavigate();
  const {
    conversations,
    messagingContacts,
    startConversationWithStudent,
    refreshCommunicationHub,
  } = useInstructorDemo();
  const [query, setQuery] = useState('');
  const [startingKey, setStartingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      const nameAr = conv.participantName?.ar.toLowerCase() ?? '';
      const nameEn = conv.participantName?.en.toLowerCase() ?? '';
      const courseAr = conv.courseTitle?.ar.toLowerCase() ?? '';
      const courseEn = conv.courseTitle?.en.toLowerCase() ?? '';
      return nameAr.includes(q) || nameEn.includes(q) || courseAr.includes(q) || courseEn.includes(q);
    });
  }, [conversations, query]);

  const handleStartChat = async (courseId: string, studentUserId: string) => {
    const key = `${courseId}:${studentUserId}`;
    setStartingKey(key);
    setErrorMsg(null);
    const res = await startConversationWithStudent(courseId, studentUserId);
    setStartingKey(null);
    if (!res.conversationId) {
      setErrorMsg(res.error || (isAr ? 'تعذر فتح المحادثة.' : 'Failed to open conversation.'));
      return;
    }
    navigate(`/instructor/messages/${res.conversationId}`);
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('instructor.messages.title')}
        subtitle={
          isAr
            ? 'تواصل مباشرةً مع طلابك بشكل فردي، أو أرسل رسالة جماعية لجميع طلاب أي دورة دفعة واحدة.'
            : 'Chat 1-on-1 with enrolled students or send a bulk broadcast message to an entire course.'
        }
        breadcrumbs={[
          { label: t('instructor.nav.dashboard'), to: '/instructor' },
          { label: t('instructor.nav.messages') },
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
            <Link to="/instructor/announcements" className="ui-btn ui-btn--primary ui-btn--sm">
              <Megaphone size={14} aria-hidden="true" />{' '}
              {isAr ? 'رسالة جماعية لطلاب دورة' : 'Broadcast to Course'}
            </Link>
          </div>
        }
      />

      {errorMsg ? <Alert variant="error" title={errorMsg} /> : null}

      {messagingContacts.length > 0 ? (
        <Card className="details-stack" style={{ gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageSquarePlus size={18} style={{ color: 'var(--brand-teal)' }} aria-hidden="true" />
            <h2 className="text-h3">
              {isAr ? 'بدء محادثة فردية مع طالب مشارك' : 'Start 1-on-1 Chat with an Enrolled Student'}
            </h2>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {messagingContacts.map((contact) => {
              const key = `${contact.courseId}:${contact.userId}`;
              return (
                <Button
                  key={key}
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={startingKey === key}
                  onClick={() => void handleStartChat(contact.courseId, contact.userId)}
                >
                  <MessageSquarePlus size={14} aria-hidden="true" />{' '}
                  {startingKey === key
                    ? isAr
                      ? 'جارٍ الفتح...'
                      : 'Opening...'
                    : `${contact.name[locale]} · ${contact.courseTitle[locale]}`}
                </Button>
              );
            })}
          </div>
        </Card>
      ) : null}

      <div className="messages-layout">
        <div className="details-stack" style={{ gap: 12 }}>
          <SearchBar
            value={query}
            onChange={setQuery}
            placeholder={t('instructor.messages.searchPlaceholder')}
          />
          {filtered.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filtered.map((conv) => (
                <InstructorConversationListItem key={conv.id} conversation={conv} />
              ))}
            </div>
          ) : (
            <Card>
              <p className="text-small">
                {isAr
                  ? 'لا توجد محادثات حتى الآن. يمكنك اختيار طالب أعلاه أو إرسال رسالة جماعية لطلاب دورتك.'
                  : 'No conversations yet. Pick an enrolled student above or send a course broadcast.'}
              </p>
            </Card>
          )}
        </div>

        <EmptyState
          icon={<Mail size={24} />}
          title={t('instructor.messages.title')}
          description={t('instructor.messages.selectPrompt')}
        />
      </div>
    </div>
  );
}
