import type { FaqItem } from './types';

export const MOCK_FAQS: FaqItem[] = [
  {
    id: 'faq-1',
    question: {
      ar: 'هل تقتصر أكاديمية أثر على مجال البرمجة والهندسة فقط؟',
      en: 'Is ATHAR ACADEMY limited to engineering and technology?',
    },
    answer: {
      ar: 'لا، أكاديمية أثر منصة تعليمية متعددة التخصصات تشمل الهندسة والتقنية والأعمال والتصميم والإعلام والتطوير الشخصي والعلوم والتعليم.',
      en: 'No. ATHAR ACADEMY is a multi-disciplinary platform spanning engineering, technology, business, design, digital media, personal development, and education.',
    },
  },
  {
    id: 'faq-2',
    question: {
      ar: 'كيف تعمل آلية الالتحاق بالدورات في المنصة؟',
      en: 'How does course enrollment work on the platform?',
    },
    answer: {
      ar: 'يستطيع المتعلم تصفح الدورات المتاحة وتقديم طلب التحاق، وبعد تأكيد الدفع أو اعتماد الطلب يتم تفعيل الوصول الفوري إلى الدروس والمرفقات وتتبع التقدم.',
      en: 'Learners browse available courses and submit an enrollment request. Once payment or enrollment is confirmed, immediate access to lessons, resources, and progress tracking is granted.',
    },
  },
  {
    id: 'faq-3',
    question: {
      ar: 'هل المنصة متاحة باللغتين العربية والإنجليزية؟',
      en: 'Is the platform available in both Arabic and English?',
    },
    answer: {
      ar: 'نعم، يدعم الموقع بالكامل اللغتين العربية (RTL) والإنجليزية (LTR) مع إمكانية التبديل الفوري بينهما وحفظ التفضيل تلقائيًا.',
      en: 'Yes. Every page supports full Arabic (RTL) and English (LTR) layouts with instant switching and saved user preference.',
    },
  },
  {
    id: 'faq-4',
    question: {
      ar: 'هل يمكنني تسجيل الدخول بحساب Google؟',
      en: 'Can I sign in with my Google account?',
    },
    answer: {
      ar: 'نعم، يمكنك إنشاء حساب طالب جديد أو تسجيل الدخول مباشرة باستخدام حساب Google أو البريد الإلكتروني وكلمة المرور.',
      en: 'Yes. You can create a student account or sign in directly using your Google account or email and password.',
    },
  },
];
