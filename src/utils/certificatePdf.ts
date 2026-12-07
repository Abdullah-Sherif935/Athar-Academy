import { BRAND_CONFIG } from '../config/brand';
import type { LiveCertificateRecord } from '../services/certificateService';

const CANVAS_W = 2480; // A4 Landscape @ ~212 DPI (297mm x 210mm exact aspect ratio)
const CANVAS_H = 1754;
const PDF_PAGE_W_PT = 841.89; // A4 Landscape width in PDF points
const PDF_PAGE_H_PT = 595.28; // A4 Landscape height in PDF points

function formatCompletionDateLabel(isoDate: string, locale: 'ar' | 'en'): string {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function formatCourseHoursLabel(hours: number, locale: 'ar' | 'en'): string {
  const clean = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, '');
  if (locale === 'ar') {
    return `${clean} ساعة تدريبية`;
  }
  return `${clean} Training Hour${hours === 1 ? '' : 's'}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load certificate logo image.'));
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(i).join(' ');
        lines.push(rest);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Renders the branded ATHAR ACADEMY certificate onto a high-DPI A4 Landscape canvas
 * using the browser's native Arabic (Cairo) & English (Inter) text shaping engine.
 */
async function renderCertificateCanvas(
  cert: LiveCertificateRecord,
  locale: 'ar' | 'en',
): Promise<HTMLCanvasElement> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  const isAr = locale === 'ar';
  const fontPrimary = isAr ? '"Cairo", "Inter", sans-serif' : '"Inter", "Cairo", sans-serif';

  // 1. Clean ivory-white paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle corner architectural triangles in ATHAR brand colors (#142B4A, #16B8A6, #F59E0B)
  ctx.fillStyle = '#142B4A';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(310, 0);
  ctx.lineTo(0, 310);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(CANVAS_W, CANVAS_H);
  ctx.lineTo(CANVAS_W - 310, CANVAS_H);
  ctx.lineTo(CANVAS_W, CANVAS_H - 310);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#16B8A6';
  ctx.beginPath();
  ctx.moveTo(0, 310);
  ctx.lineTo(310, 0);
  ctx.lineTo(360, 0);
  ctx.lineTo(0, 360);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.moveTo(CANVAS_W, CANVAS_H - 310);
  ctx.lineTo(CANVAS_W - 310, CANVAS_H);
  ctx.lineTo(CANVAS_W - 360, CANVAS_H);
  ctx.lineTo(CANVAS_W, CANVAS_H - 360);
  ctx.closePath();
  ctx.fill();

  // 2. Executive Double Frame (Navy outer + Gold inner)
  ctx.strokeStyle = '#142B4A';
  ctx.lineWidth = 10;
  ctx.strokeRect(72, 72, CANVAS_W - 144, CANVAS_H - 144);

  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 3;
  ctx.strokeRect(94, 94, CANVAS_W - 188, CANVAS_H - 188);

  // 3. Official ATHAR ACADEMY Logo (centered top, object-fit contain)
  try {
    const logoImg = await loadImage(BRAND_CONFIG.assets.primaryLogo);
    const maxLogoW = 460;
    const maxLogoH = 150;
    const ratio = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height);
    const drawW = logoImg.width * ratio;
    const drawH = logoImg.height * ratio;
    ctx.drawImage(logoImg, (CANVAS_W - drawW) / 2, 138, drawW, drawH);
  } catch {
    ctx.fillStyle = '#142B4A';
    ctx.font = '800 54px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ATHAR ACADEMY', CANVAS_W / 2, 225);
  }

  // Brand Tagline
  ctx.textAlign = 'center';
  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 26px ${fontPrimary}`;
  ctx.fillText(
    isAr
      ? 'أكاديمية أثر · تعلّم · تطوّر · اصنع أثرًا'
      : 'ATHAR ACADEMY · LEARN · GROW · MAKE AN IMPACT',
    CANVAS_W / 2,
    330,
  );

  // 4. Certificate Heading
  ctx.fillStyle = '#142B4A';
  ctx.font = `800 76px ${fontPrimary}`;
  ctx.fillText(
    isAr ? 'شهادة إتمام دورة تدريبية' : 'CERTIFICATE OF COMPLETION',
    CANVAS_W / 2,
    450,
  );

  // Decorative Teal + Gold Divider
  ctx.fillStyle = '#16B8A6';
  ctx.fillRect(CANVAS_W / 2 - 220, 484, 210, 6);
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(CANVAS_W / 2 + 10, 484, 210, 6);

  // 5. Presented To + Student Name
  ctx.fillStyle = '#475569';
  ctx.font = `600 34px ${fontPrimary}`;
  ctx.fillText(
    isAr ? 'تشهد أكاديمية أثر بأن المتدرب / المتدربة' : 'THIS CERTIFICATE IS PROUDLY PRESENTED TO',
    CANVAS_W / 2,
    568,
  );

  const studentName = (cert.studentName[locale] || cert.studentName.ar || cert.studentName.en).trim();
  ctx.fillStyle = '#2563EB';
  ctx.font = `800 84px ${fontPrimary}`;
  ctx.fillText(studentName, CANVAS_W / 2, 678, CANVAS_W - 360);

  // Subtle underline below student name
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CANVAS_W / 2 - 420, 712);
  ctx.lineTo(CANVAS_W / 2 + 420, 712);
  ctx.stroke();

  // 6. Course Title
  ctx.fillStyle = '#475569';
  ctx.font = `600 34px ${fontPrimary}`;
  ctx.fillText(
    isAr
      ? 'قد أتمّ بنجاح جميع متطلبات الدورة التدريبية'
      : 'FOR SUCCESSFULLY COMPLETING ALL REQUIREMENTS OF THE COURSE',
    CANVAS_W / 2,
    788,
  );

  const courseTitle = (cert.courseTitle[locale] || cert.courseTitle.ar || cert.courseTitle.en).trim();
  ctx.fillStyle = '#142B4A';
  ctx.font = `800 58px ${fontPrimary}`;
  const titleLines = wrapTextLines(ctx, courseTitle, CANVAS_W - 420, 2);
  titleLines.forEach((line, i) => {
    ctx.fillText(line, CANVAS_W / 2, 875 + i * 74);
  });

  // Optional custom note added by instructor
  const customNote = (cert.customNote[locale] || cert.customNote.ar || cert.customNote.en).trim();
  const afterTitleY = titleLines.length > 1 ? 995 : 948;
  if (customNote) {
    ctx.fillStyle = '#0F766E';
    ctx.font = `600 30px ${fontPrimary}`;
    ctx.fillText(customNote, CANVAS_W / 2, afterTitleY, CANVAS_W - 420);
  }

  // 7. Three Metadata Cards (Training Hours · Completion Date · Certificate Code)
  const cardY = 1055;
  const cardH = 158;
  const cardW = 580;
  const gap = 50;
  const totalRowW = cardW * 3 + gap * 2;
  const startX = (CANVAS_W - totalRowW) / 2;

  const metaCards = [
    {
      label: isAr ? 'عدد الساعات التدريبية' : 'TRAINING HOURS',
      value: formatCourseHoursLabel(cert.courseHours, locale),
      accent: '#16B8A6',
    },
    {
      label: isAr ? 'تاريخ إتمام الدورة' : 'COMPLETION DATE',
      value: formatCompletionDateLabel(cert.completionDate, locale),
      accent: '#2563EB',
    },
    {
      label: isAr ? 'رقم التحقق للشهادة' : 'CERTIFICATE ID',
      value: cert.certificateCode,
      accent: '#F59E0B',
      forceLtr: true,
    },
  ];

  metaCards.forEach((card, idx) => {
    const cx = startX + idx * (cardW + gap);
    drawRoundedRect(ctx, cx, cardY, cardW, cardH, 20);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Top accent bar
    ctx.fillStyle = card.accent;
    ctx.fillRect(cx + 24, cardY, cardW - 48, 7);

    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.fillStyle = '#64748B';
    ctx.font = `700 26px ${fontPrimary}`;
    ctx.fillText(card.label, cx + cardW / 2, cardY + 58);

    ctx.direction = card.forceLtr ? 'ltr' : isAr ? 'rtl' : 'ltr';
    ctx.fillStyle = '#142B4A';
    ctx.font = `800 34px ${card.forceLtr ? '"Inter", sans-serif' : fontPrimary}`;
    ctx.fillText(card.value, cx + cardW / 2, cardY + 116, cardW - 48);
  });

  // 8. Footer: Instructor Signature + Official Verified Seal + Platform Signature
  const sigY = 1430;
  const leftColX = 560;
  const rightColX = CANVAS_W - 560;

  // Instructor Signature Block
  ctx.direction = isAr ? 'rtl' : 'ltr';
  const instName = cert.instructorName[locale] || cert.instructorName.ar || cert.instructorName.en;
  const instTitle = cert.instructorTitle[locale] || (isAr ? 'محاضر الدورة' : 'Course Instructor');

  ctx.fillStyle = '#142B4A';
  ctx.font = `800 38px ${fontPrimary}`;
  ctx.fillText(instName, isAr ? rightColX : leftColX, sigY - 22, 520);

  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo((isAr ? rightColX : leftColX) - 220, sigY + 10);
  ctx.lineTo((isAr ? rightColX : leftColX) + 220, sigY + 10);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = `600 26px ${fontPrimary}`;
  ctx.fillText(instTitle, isAr ? rightColX : leftColX, sigY + 52, 520);

  // Platform Authority Signature Block
  ctx.fillStyle = '#142B4A';
  ctx.font = `800 38px ${fontPrimary}`;
  ctx.fillText(
    isAr ? 'إدارة أكاديمية أثر' : 'ATHAR ACADEMY',
    isAr ? leftColX : rightColX,
    sigY - 22,
    520,
  );

  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo((isAr ? leftColX : rightColX) - 220, sigY + 10);
  ctx.lineTo((isAr ? leftColX : rightColX) + 220, sigY + 10);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = `600 26px ${fontPrimary}`;
  ctx.fillText(
    isAr ? 'الاعتماد الأكاديمي الرسمي' : 'Official Academic Verification',
    isAr ? leftColX : rightColX,
    sigY + 52,
    520,
  );

  // Center Official Gold & Navy Verification Seal
  const sealX = CANVAS_W / 2;
  const sealY = sigY - 6;
  ctx.beginPath();
  ctx.arc(sealX, sealY, 96, 0, Math.PI * 2);
  ctx.fillStyle = '#142B4A';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#F59E0B';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(sealX, sealY, 76, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#16B8A6';
  ctx.stroke();

  ctx.direction = 'ltr';
  ctx.fillStyle = '#F59E0B';
  ctx.font = '800 24px "Inter", sans-serif';
  ctx.fillText('VERIFIED', sealX, sealY - 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px "Inter", sans-serif';
  ctx.fillText('ATHAR', sealX, sealY + 22);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px "Inter", sans-serif';
  ctx.fillText(cert.completionDate.slice(0, 4), sealX, sealY + 50);

  // Bottom verification domain note
  ctx.direction = 'ltr';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 22px "Inter", sans-serif';
  ctx.fillText(
    `ATHAR ACADEMY · https://athar.eng-abdullah.work · ID: ${cert.certificateCode}`,
    CANVAS_W / 2,
    CANVAS_H - 122,
  );

  return canvas;
}

/**
 * Encodes a JPEG Uint8Array into a standards-compliant A4 Landscape `%PDF-1.4` binary Blob
 * with zero external dependencies.
 */
function buildPdfFromJpegBytes(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number,
): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLength += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Obj 1: Catalog
  offsets.push(byteLength);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets.push(byteLength);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // Obj 3: Page (A4 Landscape)
  offsets.push(byteLength);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_W_PT} ${PDF_PAGE_H_PT}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // Obj 4: Embedded JPEG Image XObject
  offsets.push(byteLength);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // Obj 5: Page Content Stream drawing image full-bleed onto A4 Landscape page
  const contentStream = `q\n${PDF_PAGE_W_PT} 0 0 ${PDF_PAGE_H_PT} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLength);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`,
  );

  // Cross-reference table
  const xrefStart = byteLength;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`,
  );

  const blobParts: BlobPart[] = chunks.map((chunk) => chunk.slice().buffer);
  return new Blob(blobParts, { type: 'application/pdf' });
}

/**
 * Generates and downloads an official A4 Landscape PDF certificate for the student or instructor.
 */
export async function generateCertificatePdfBlob(
  cert: LiveCertificateRecord,
  locale: 'ar' | 'en',
): Promise<Blob> {
  const canvas = await renderCertificateCanvas(cert, locale);
  const jpegBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to render certificate image.'))),
      'image/jpeg',
      0.94,
    );
  });
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  return buildPdfFromJpegBytes(jpegBytes, canvas.width, canvas.height);
}

export async function downloadCertificatePdf(
  cert: LiveCertificateRecord,
  locale: 'ar' | 'en',
): Promise<void> {
  const pdfBlob = await generateCertificatePdfBlob(cert, locale);
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ATHAR-Certificate-${cert.certificateCode || 'Completion'}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
