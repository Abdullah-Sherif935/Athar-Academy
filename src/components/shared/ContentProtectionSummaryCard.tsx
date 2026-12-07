import { RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../app/providers/I18nProvider';
import {
  fetchContentProtectionSummary,
  type ContentProtectionSummaryRow,
} from '../../services/contentProtectionService';
import { Alert, Badge, Button, Card, EmptyState } from '../ui';

export interface ContentProtectionSummaryCardProps {
  /** Optional course UUID filter; when omitted, RPC returns all authorized courses. */
  courseId?: string | null;
}

export function ContentProtectionSummaryCard({
  courseId = null,
}: ContentProtectionSummaryCardProps) {
  const { locale } = useI18n();
  const isAr = locale === 'ar';

  const [rows, setRows] = useState<ContentProtectionSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    const res = await fetchContentProtectionSummary(courseId);
    if (res.error) {
      setError(res.error);
    } else {
      setError(null);
      setRows(res.rows);
    }
    setLoading(false);
  }, [courseId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const formatDateTime = (iso: string): string => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(isAr ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  return (
    <Card className="details-stack" style={{ gap: 14 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldAlert size={20} style={{ color: 'var(--brand-orange)', flexShrink: 0 }} aria-hidden="true" />
          <div>
            <h2 className="text-h3" style={{ margin: 0 }}>
              {isAr ? 'سجل محاولات تصوير المحتوى' : 'Content Capture Attempts'}
            </h2>
            <p className="text-caption" style={{ color: 'var(--text-secondary)', margin: 0 }}>
              {isAr
                ? 'ملخص تنبيهات حماية محتوى الدروس حسب الطالب والدورة (للمراجعة والمتابعة).'
                : 'Summary of lesson content-protection events per student and course.'}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={loading}
          onClick={() => void loadSummary()}
        >
          <RefreshCw size={14} aria-hidden="true" /> {isAr ? 'تحديث' : 'Refresh'}
        </Button>
      </div>

      {error ? (
        <Alert variant="error" title={isAr ? 'تعذر تحميل السجل' : 'Failed to load summary'}>
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <p className="text-small" style={{ color: 'var(--text-secondary)', margin: 0 }}>
          {isAr ? 'جارٍ تحميل سجل الحماية...' : 'Loading content protection log...'}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert size={22} />}
          title={isAr ? 'لا توجد محاولات مسجّلة حتى الآن' : 'No capture attempts recorded'}
          description={
            isAr
              ? 'ستظهر هنا أي محاولات تصوير شاشة أو أحداث حماية محتوى يسجلها مشغل الدروس.'
              : 'Any screenshot attempts or content-protection events recorded by the lesson player will appear here.'
          }
        />
      ) : (
        <div style={{ width: '100%', overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              minWidth: 640,
            }}
          >
            <thead>
              <tr
                style={{
                  background: 'var(--surface-subtle)',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <th
                  className="text-caption"
                  style={{
                    textAlign: 'start',
                    padding: '10px 12px',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {isAr ? 'الطالب' : 'Student'}
                </th>
                <th
                  className="text-caption"
                  style={{
                    textAlign: 'start',
                    padding: '10px 12px',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {isAr ? 'الدورة' : 'Course'}
                </th>
                <th
                  className="text-caption"
                  style={{
                    textAlign: 'center',
                    padding: '10px 12px',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {isAr ? 'محاولات التصوير' : 'Screenshot Attempts'}
                </th>
                <th
                  className="text-caption"
                  style={{
                    textAlign: 'center',
                    padding: '10px 12px',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {isAr ? 'إخفاء التبويب' : 'Tab Hidden'}
                </th>
                <th
                  className="text-caption"
                  style={{
                    textAlign: 'center',
                    padding: '10px 12px',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {isAr ? 'الإجمالي' : 'Total'}
                </th>
                <th
                  className="text-caption"
                  style={{
                    textAlign: 'start',
                    padding: '10px 12px',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {isAr ? 'آخر محاولة' : 'Last Attempt'}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const studentName =
                  (isAr ? row.studentNameAr : row.studentNameEn) ||
                  row.studentNameEn ||
                  row.studentNameAr ||
                  row.studentEmail;
                const courseTitle =
                  (isAr ? row.courseTitleAr : row.courseTitleEn) ||
                  row.courseTitleEn ||
                  row.courseTitleAr;

                return (
                  <tr
                    key={`${row.studentId}:${row.courseId}`}
                    style={{ borderBottom: '1px solid var(--border)' }}
                  >
                    <td style={{ padding: '10px 12px' }}>
                      <div className="text-small" style={{ fontWeight: 600 }}>
                        {studentName}
                      </div>
                      <div
                        className="text-caption"
                        style={{
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <bdi className="ltr-inline">{row.studentEmail}</bdi>
                        <span
                          className="ltr-inline"
                          style={{
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            fontSize: '0.72rem',
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: 'var(--surface-subtle)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          ID: {row.studentId.slice(0, 8).toUpperCase()}
                        </span>
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div className="text-small" style={{ fontWeight: 600 }}>
                        {courseTitle}
                      </div>
                      {row.courseCode ? (
                        <div className="text-caption" style={{ color: 'var(--text-secondary)' }}>
                          <bdi className="ltr-inline">{row.courseCode}</bdi>
                        </div>
                      ) : null}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                      <Badge variant={row.screenshotKeyCount > 0 ? 'warning' : 'neutral'}>
                        {row.screenshotKeyCount}
                      </Badge>
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                      <Badge variant="neutral">{row.tabHiddenCount}</Badge>
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                      <Badge variant={row.totalCount >= 5 ? 'error' : 'brand'}>
                        {row.totalCount}
                      </Badge>
                    </td>
                    <td
                      className="text-caption"
                      style={{
                        padding: '10px 12px',
                        color: 'var(--text-secondary)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatDateTime(row.lastEventAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
