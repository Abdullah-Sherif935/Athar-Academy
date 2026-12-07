import primaryLogo from '../assets/athar-logo-horizontal.png';
import primaryLogoDark from '../assets/athar-logo-horizontal-dark.png';
import appIcon from '../assets/athar-logo-icon.png';

export const BRAND_CONFIG = {
  name: {
    en: 'ATHAR ACADEMY',
    ar: 'أكاديمية أثر',
  },
  tagline: {
    en: 'LEARN · GROW · MAKE AN IMPACT',
    ar: 'تعلّم · تطوّر · اصنع أثرًا',
  },
  promise: {
    en: 'Learning should create a lasting, positive impact.',
    ar: 'التعلّم يجب أن يصنع أثرًا إيجابيًا مستدامًا.',
  },
  assets: {
    primaryLogo,
    primaryLogoDark,
    appIcon,
  },
  alt: {
    en: 'ATHAR ACADEMY logo',
    ar: 'شعار أكاديمية أثر',
  },
  supportEmail: 'support@athar.eng-abdullah.work',
} as const;
