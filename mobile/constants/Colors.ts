/**
 * Jimamet Fresh Market Palette (adapted from Figma Grocery App design, WCAG AA verified)
 */

const Colors = {
  // Primary greens: AA-safe readable green for text/CTAs + Figma fresh lime accents
  primary: '#3B7A0A',
  primaryDark: '#2E6905',
  primaryGradient: ['#3D7F09', '#2B6404'] as readonly [string, string],
  primaryUi: '#4D9B0F',
  primaryAccent: '#6CC51D',
  primarySoft: '#AEDC81',
  primaryLight: '#EBFFD7',

  // Surfaces (matching Figma Colors frame)
  surface: '#F4F5F9',
  surfaceCard: '#FFFFFF',
  surfaceContainer: '#F5F5F5',
  border: '#EBEBEB',

  // Ink & muted grey (AA-verified on #FFFFFF and #F4F5F9)
  text: '#111411',
  textSecondary: '#4B5057',
  textMuted: '#5C6066',

  // Semantic status
  error: '#B91C1C',
  errorContainer: '#FEE2E2',
  errorBorder: '#FECACA',
  warning: '#9A3412',
  warningContainer: '#FFF7ED',
  warningBorder: '#FED7AA',
  info: '#1D4ED8',
  infoContainer: '#EFF6FF',
  infoBorder: '#BFDBFE',
};

export const Fonts = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semiBold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
} as const;

export default Colors;
