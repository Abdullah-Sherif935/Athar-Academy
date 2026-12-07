import { Mail, MessageSquarePlus, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../../app/providers/I18nProvider';
import { SearchBar } from '../../../components/shared';
import { Alert, Button, Card, EmptyState } from '../../../components/ui';
import { ConversationListItem } from '../components/ConversationListItem';
import { StudentPageHeader } from '../components/StudentPageHeader';
import { useStudentDemo } from '../context/StudentDemoContext';

export function MessagesPage() {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const navigate = useNavigate();
  const {
    conversations,
    messagingContacts,
    startConversationWithInstructor,
    refreshCommunicationHub,
  } = useStudentDemo();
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

  const handleStartChat = async (courseId: string, instructorUserId: string) => {
    const key = `${courseId}:${instructorUserId}`;
    setStartingKey(key);
    setErrorMsg(null);
    const res = await startConversationWithInstructor(courseId, instructorUserId);
    setStartingKey(null);
    if (!res.conversationId) {
      setErrorMsg(res.error || (isAr ? 'تعذر بدء المحادثة.' : 'Failed to start conversation.'));
      return;
    }
    navigate(`/student/messages/${res.conversationId}`);
  };

  return (
    <div className="details-stack">
      <StudentPageHeader
        title={t('student.messages.title')}
        subtitle={
          isAr
            ? 'تواصل مباشرةً وبشكل خاص مع محاضري دوراتك المسجّل بها واستقبل تحديثاتهم الفردية.'
            : 'Message your course instructors directly in private 1-on-1 conversations.'
        }
        breadcrumbs={[
          { label: t('student.nav.dashboard'), to: '/student' },
          { label: t('student.nav.messages') },
        ]}
        action={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void refreshCommunicationHub()}
          >
            <RefreshCw size={14} aria-hidden="true" /> {isAr ? 'تحديث' : 'Refresh'}
          </Button>
        }
      />

      {errorMsg ? <Alert variant="error" title={errorMsg} /> : null}

      {/* Start a new direct 1-to-1 chat with any enrolled course instructor */}
      {messagingContacts.length > 0 ? (
        <Card className="details-stack" style={{ gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageSquarePlus size={18} style={{ color: 'var(--brand-blue)' }} aria-hidden="true" />
            <h2 className="text-h3">
              {isAr ? 'بدء محادثة مباشرة مع المحاضر' : 'Start Direct Chat with Instructor'}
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
                      ? 'جارٍ فتح المحادثة...'
                      : 'Opening chat...'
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
            placeholder={t('student.messages.searchPlaceholder')}
          />

          {filtered.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filtered.map((conv) => (
                <ConversationListItem key={conv.id} conversation={conv} />
              ))}
            </div>
          ) : (
            <Card>
              <p className="text-small">
                {isAr
                  ? 'لا توجد محادثات بعد. اختر محاضر أي دورة أعلاه لبدء التواصل المباشر.'
                  : 'No conversations yet. Pick an instructor above to start messaging.'}
              </p>
            </Card>
          )}
        </div>

        <EmptyState
          icon={<Mail size={24} />}
          title={t('student.messages.title')}
          description={t('student.messages.selectPrompt')}
        />
      </div>
    </div>
  );
}
