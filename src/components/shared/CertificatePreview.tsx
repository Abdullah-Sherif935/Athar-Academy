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

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      style={{
        position: 'relative',
        background: '#FFFFFF',
        color: '#142B4A',
        border: '4px solid #142B4A',
        borderRadius: 12,
        padding: 'clamp(16px, 3vw, 28px)',
        boxShadow: '0 10px 30px rgba(20, 43, 74, 0.12)',
        overflow: 'hidden',
        textAlign: 'center',
      }}
    >
      {/* Inner Gold Frame */}
      <div
        style={{
          border: '1.5px solid #F59E0B',
          borderRadius: 8,
          padding: 'clamp(16px, 3vw, 28px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
        }}
      >
        {/* Official ATHAR ACADEMY Logo */}
        <img
          src={BRAND_CONFIG.assets.primaryLogo}
          alt={BRAND_CONFIG.alt[locale]}
          style={{
            height: 52,
            maxWidth: '75%',
            objectFit: 'contain',
          }}
        />

        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', letterSpacing: '0.04em' }}>
          {isAr
            ? 'أكاديمية أثر · تعلّم · تطوّر · اصنع أثرًا'
            : 'ATHAR ACADEMY · LEARN · GROW · MAKE AN IMPACT'}
        </div>

        <h3
          style={{
            margin: '4px 0 0',
            fontSize: 'clamp(1.2rem, 2.4vw, 1.65rem)',
            fontWeight: 800,
            color: '#142B4A',
          }}
        >
          {isAr ? 'شهادة إتمام دورة تدريبية' : 'CERTIFICATE OF COMPLETION'}
        </h3>

        <div style={{ display: 'flex', gap: 6, width: 120, justifyContent: 'center' }} aria-hidden="true">
          <span style={{ flex: 1, height: 3, borderRadius: 4, background: '#16B8A6' }} />
          <span style={{ flex: 1, height: 3, borderRadius: 4, background: '#F59E0B' }} />
        </div>

        <div style={{ fontSize: '0.85rem', color: '#475569', fontWeight: 600 }}>
          {isAr ? 'تشهد أكاديمية أثر بأن المتدرب / المتدربة' : 'THIS CERTIFICATE IS PROUDLY PRESENTED TO'}
        </div>

        <div
          style={{
            fontSize: 'clamp(1.3rem, 2.8vw, 1.9rem)',
            fontWeight: 800,
            color: '#2563EB',
            borderBottom: '1.5px solid #CBD5E1',
            paddingBottom: 6,
            paddingInline: 20,
            maxWidth: '100%',
            wordBreak: 'break-word',
          }}
        >
          {studentName}
        </div>

        <div style={{ fontSize: '0.85rem', color: '#475569', fontWeight: 600 }}>
          {isAr
            ? 'قد أتمّ بنجاح جميع متطلبات الدورة التدريبية'
            : 'FOR SUCCESSFULLY COMPLETING ALL REQUIREMENTS OF THE COURSE'}
        </div>

        <div
          style={{
            fontSize: 'clamp(1.05rem, 2vw, 1.35rem)',
            fontWeight: 800,
            color: '#142B4A',
            maxWidth: '92%',
          }}
        >
          {courseTitle}
        </div>

        {customNote ? (
          <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#0F766E', maxWidth: '88%' }}>
            {customNote}
          </div>
        ) : null}

        {/* Metadata Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 10,
            width: '100%',
            marginTop: 6,
          }}
        >
          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderTop: '3px solid #16B8A6',
              borderRadius: 8,
              padding: '10px 8px',
            }}
          >
            <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>
              {isAr ? 'عدد الساعات التدريبية' : 'TRAINING HOURS'}
            </div>
            <div style={{ fontSize: '0.9rem', color: '#142B4A', fontWeight: 800, marginTop: 4 }}>
              {formatCourseHoursLabel(certificate.courseHours, locale)}
            </div>
          </div>

          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderTop: '3px solid #2563EB',
              borderRadius: 8,
              padding: '10px 8px',
            }}
          >
            <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>
              {isAr ? 'تاريخ إتمام الدورة' : 'COMPLETION DATE'}
            </div>
            <div style={{ fontSize: '0.9rem', color: '#142B4A', fontWeight: 800, marginTop: 4 }}>
              {formatDateReadable(certificate.completionDate, locale)}
            </div>
          </div>

          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderTop: '3px solid #F59E0B',
              borderRadius: 8,
              padding: '10px 8px',
            }}
          >
            <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>
              {isAr ? 'رقم الشهادة' : 'CERTIFICATE ID'}
            </div>
            <div
              className="ltr-inline"
              style={{ fontSize: '0.88rem', color: '#142B4A', fontWeight: 800, marginTop: 4 }}
            >
              {certificate.certificateCode}
            </div>
          </div>
        </div>

        {/* Signature Footer */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-around',
            gap: 16,
            width: '100%',
            marginTop: 10,
            paddingTop: 12,
            borderTop: '1px solid #E2E8F0',
          }}
        >
          <div style={{ minWidth: 140 }}>
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#142B4A' }}>
              {instructorName}
            </div>
            <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: 2 }}>
              {instructorTitle}
            </div>
          </div>

          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: '50%',
              background: '#142B4A',
              border: '3px solid #F59E0B',
              color: '#FFFFFF',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.58rem',
              fontWeight: 800,
              lineHeight: 1.2,
            }}
            aria-hidden="true"
          >
            <span style={{ color: '#F59E0B' }}>VERIFIED</span>
            <span>ATHAR</span>
          </div>

          <div style={{ minWidth: 140 }}>
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#142B4A' }}>
              {isAr ? 'إدارة أكاديمية أثر' : 'ATHAR ACADEMY'}
            </div>
            <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: 2 }}>
              {isAr ? 'الاعتماد الأكاديمي الرسمي' : 'Official Verification'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
