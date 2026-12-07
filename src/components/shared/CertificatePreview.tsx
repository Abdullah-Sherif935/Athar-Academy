import { BRAND_CONFIG } from '../../config/brand';
import type { LiveCertificateRecord } from '../../services/certificateService';
import { formatCourseHoursLabel } from '../../utils/certificatePdf';

function formatDateReadable(isoDate: string, locale: 'ar' | 'en'): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Exact A4 Landscape (297mm x 210mm, aspect-ratio 297/210) visual preview matching
 * the exported A4 Landscape PDF (`certificatePdf.ts`) 1:1 using container-relative units (`cqw`).
 */
export function CertificatePreview({
  certificate,
  locale,
}: {
  certificate: LiveCertificateRecord;
  locale: 'ar' | 'en';
}) {
  const isAr = locale === 'ar';
  const studentName =
    certificate.studentName[locale] || certificate.studentName.ar || certificate.studentName.en;
  const courseTitle =
    certificate.courseTitle[locale] || certificate.courseTitle.ar || certificate.courseTitle.en;
  const instructorName =
    certificate.instructorName[locale] ||
    certificate.instructorName.ar ||
    certificate.instructorName.en;
  const instructorTitle =
    certificate.instructorTitle[locale] || (isAr ? 'محاضر الدورة' : 'Course Instructor');
  const customNote = (
    certificate.customNote[locale] ||
    certificate.customNote.ar ||
    certificate.customNote.en
  ).trim();
  const yearLabel = (certificate.completionDate || '').slice(0, 4) || String(new Date().getFullYear());

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 960,
        marginInline: 'auto',
      }}
    >
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '297 / 210',
          containerType: 'inline-size',
          background: '#FFFFFF',
          color: '#142B4A',
          borderRadius: 10,
          boxShadow: '0 14px 36px rgba(20, 43, 74, 0.16)',
          overflow: 'hidden',
          textAlign: 'center',
          fontFamily: isAr ? '"Cairo", "Inter", sans-serif' : '"Inter", "Cairo", sans-serif',
        }}
      >
        {/* Corner Architectural Ribbons matching A4 Landscape PDF */}
        <svg
          viewBox="0 0 2480 1754"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        >
          <polygon points="0,0 310,0 0,310" fill="#142B4A" />
          <polygon points="0,310 310,0 360,0 0,360" fill="#16B8A6" />
          <polygon points="2480,1754 2170,1754 2480,1444" fill="#142B4A" />
          <polygon points="2480,1444 2170,1754 2120,1754 2480,1394" fill="#F59E0B" />
        </svg>

        {/* Outer Navy Frame */}
        <div
          style={{
            position: 'absolute',
            inset: '3%',
            border: '0.4cqw solid #142B4A',
            padding: '0.9cqw',
            boxSizing: 'border-box',
            display: 'flex',
          }}
        >
          {/* Inner Gold Frame */}
          <div
            style={{
              flex: 1,
              border: '0.14cqw solid #F59E0B',
              padding: '2.2cqw 4.5cqw 1.8cqw',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxSizing: 'border-box',
              overflow: 'hidden',
            }}
          >
            {/* Header: Official Logo + Tagline + Title */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5cqw' }}>
              <img
                src={BRAND_CONFIG.assets.primaryLogo}
                alt={BRAND_CONFIG.alt[locale]}
                style={{
                  height: '5.8cqw',
                  maxWidth: '30cqw',
                  objectFit: 'contain',
                }}
              />

              <div
                style={{
                  fontSize: '1.05cqw',
                  fontWeight: 700,
                  color: '#64748B',
                  letterSpacing: '0.03em',
                }}
              >
                {isAr
                  ? 'أكاديمية أثر · تعلّم · تطوّر · اصنع أثرًا'
                  : 'ATHAR ACADEMY · LEARN · GROW · MAKE AN IMPACT'}
              </div>

              <h3
                style={{
                  margin: '0.4cqw 0 0',
                  fontSize: '2.85cqw',
                  fontWeight: 800,
                  color: '#142B4A',
                  lineHeight: 1.2,
                }}
              >
                {isAr ? 'شهادة إتمام دورة تدريبية' : 'CERTIFICATE OF COMPLETION'}
              </h3>

              <div
                style={{
                  display: 'flex',
                  gap: '0.5cqw',
                  width: '16cqw',
                  marginTop: '0.3cqw',
                }}
                aria-hidden="true"
              >
                <span style={{ flex: 1, height: '0.26cqw', borderRadius: 4, background: '#16B8A6' }} />
                <span style={{ flex: 1, height: '0.26cqw', borderRadius: 4, background: '#F59E0B' }} />
              </div>
            </div>

            {/* Recipient & Course Block */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.6cqw',
                width: '100%',
              }}
            >
              <div style={{ fontSize: '1.35cqw', color: '#475569', fontWeight: 600 }}>
                {isAr
                  ? 'تشهد أكاديمية أثر بأن المتدرب / المتدربة'
                  : 'THIS CERTIFICATE IS PROUDLY PRESENTED TO'}
              </div>

              <div
                style={{
                  fontSize: '3.2cqw',
                  fontWeight: 800,
                  color: '#2563EB',
                  borderBottom: '0.12cqw solid #CBD5E1',
                  paddingBottom: '0.45cqw',
                  paddingInline: '4cqw',
                  maxWidth: '90%',
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {studentName}
              </div>

              <div style={{ fontSize: '1.3cqw', color: '#475569', fontWeight: 600, marginTop: '0.25cqw' }}>
                {isAr
                  ? 'قد أتمّ بنجاح جميع متطلبات الدورة التدريبية'
                  : 'FOR SUCCESSFULLY COMPLETING ALL REQUIREMENTS OF THE COURSE'}
              </div>

              <div
                style={{
                  fontSize: '2.25cqw',
                  fontWeight: 800,
                  color: '#142B4A',
                  maxWidth: '88%',
                  lineHeight: 1.25,
                }}
              >
                {courseTitle}
              </div>

              {customNote ? (
                <div
                  style={{
                    fontSize: '1.2cqw',
                    fontWeight: 700,
                    color: '#0F766E',
                    maxWidth: '85%',
                    lineHeight: 1.25,
                  }}
                >
                  {customNote}
                </div>
              ) : null}
            </div>

            {/* Metadata Strip: Always 3 Horizontal Columns */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '1.8cqw',
                width: '90%',
              }}
            >
              <div
                style={{
                  background: '#F8FAFC',
                  border: '0.12cqw solid #E2E8F0',
                  borderTop: '0.28cqw solid #16B8A6',
                  borderRadius: '0.7cqw',
                  padding: '0.9cqw 0.8cqw',
                }}
              >
                <div style={{ fontSize: '1cqw', color: '#64748B', fontWeight: 700 }}>
                  {isAr ? 'عدد الساعات التدريبية' : 'TRAINING HOURS'}
                </div>
                <div style={{ fontSize: '1.35cqw', color: '#142B4A', fontWeight: 800, marginTop: '0.35cqw' }}>
                  {formatCourseHoursLabel(certificate.courseHours, locale)}
                </div>
              </div>

              <div
                style={{
                  background: '#F8FAFC',
                  border: '0.12cqw solid #E2E8F0',
                  borderTop: '0.28cqw solid #2563EB',
                  borderRadius: '0.7cqw',
                  padding: '0.9cqw 0.8cqw',
                }}
              >
                <div style={{ fontSize: '1cqw', color: '#64748B', fontWeight: 700 }}>
                  {isAr ? 'تاريخ إتمام الدورة' : 'COMPLETION DATE'}
                </div>
                <div style={{ fontSize: '1.35cqw', color: '#142B4A', fontWeight: 800, marginTop: '0.35cqw' }}>
                  {formatDateReadable(certificate.completionDate, locale)}
                </div>
              </div>

              <div
                style={{
                  background: '#F8FAFC',
                  border: '0.12cqw solid #E2E8F0',
                  borderTop: '0.28cqw solid #F59E0B',
                  borderRadius: '0.7cqw',
                  padding: '0.9cqw 0.8cqw',
                }}
              >
                <div style={{ fontSize: '1cqw', color: '#64748B', fontWeight: 700 }}>
                  {isAr ? 'رقم التحقق للشهادة' : 'CERTIFICATE ID'}
                </div>
                <div
                  className="ltr-inline"
                  style={{
                    fontSize: '1.3cqw',
                    color: '#142B4A',
                    fontWeight: 800,
                    marginTop: '0.35cqw',
                    fontFamily: '"Inter", sans-serif',
                  }}
                >
                  {certificate.certificateCode}
                </div>
              </div>
            </div>

            {/* Footer: Always 3 Horizontal Columns (Instructor · Seal · Academy) */}
            <div style={{ width: '92%', display: 'flex', flexDirection: 'column', gap: '0.6cqw' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto 1fr',
                  alignItems: 'center',
                  gap: '2cqw',
                  width: '100%',
                }}
              >
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '1.45cqw', fontWeight: 800, color: '#142B4A' }}>
                    {instructorName}
                  </div>
                  <div
                    style={{
                      width: '68%',
                      height: '0.1cqw',
                      background: '#94A3B8',
                      margin: '0.45cqw auto',
                    }}
                  />
                  <div style={{ fontSize: '1.02cqw', color: '#64748B', fontWeight: 600 }}>
                    {instructorTitle}
                  </div>
                </div>

                {/* Official Gold & Navy Verification Seal */}
                <div
                  style={{
                    width: '7.4cqw',
                    height: '7.4cqw',
                    borderRadius: '50%',
                    background: '#142B4A',
                    border: '0.32cqw solid #F59E0B',
                    boxShadow: 'inset 0 0 0 0.45cqw #142B4A, inset 0 0 0 0.56cqw #16B8A6',
                    color: '#FFFFFF',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: '"Inter", sans-serif',
                    lineHeight: 1.15,
                  }}
                  aria-hidden="true"
                >
                  <span style={{ color: '#F59E0B', fontSize: '0.92cqw', fontWeight: 800 }}>VERIFIED</span>
                  <span style={{ fontSize: '0.88cqw', fontWeight: 700 }}>ATHAR</span>
                  <span style={{ color: '#94A3B8', fontSize: '0.72cqw', fontWeight: 600 }}>{yearLabel}</span>
                </div>

                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '1.45cqw', fontWeight: 800, color: '#142B4A' }}>
                    {isAr ? 'إدارة أكاديمية أثر' : 'ATHAR ACADEMY'}
                  </div>
                  <div
                    style={{
                      width: '68%',
                      height: '0.1cqw',
                      background: '#94A3B8',
                      margin: '0.45cqw auto',
                    }}
                  />
                  <div style={{ fontSize: '1.02cqw', color: '#64748B', fontWeight: 600 }}>
                    {isAr ? 'الاعتماد الأكاديمي الرسمي' : 'Official Academic Verification'}
                  </div>
                </div>
              </div>

              <div
                dir="ltr"
                style={{
                  fontSize: '0.88cqw',
                  color: '#94A3B8',
                  fontFamily: '"Inter", sans-serif',
                  fontWeight: 500,
                }}
              >
                {`ATHAR ACADEMY · https://athar.eng-abdullah.work · ID: ${certificate.certificateCode}`}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
