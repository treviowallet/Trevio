/**
 * Color tokens extracted from the Trevio Figma file ("Trevio | Design Base").
 *
 * `palette` holds the raw values; `colors` maps them to semantic roles.
 * Components must only consume `colors` — never `palette` or raw hex values.
 *
 * The current designs are light-only. Dark mode will add a second semantic map.
 */
const palette = {
  blue300: '#5FB0FA',
  blue400: '#2A8DEC',
  blue50: '#EAF3FC',
  blue500: '#1F75D7',
  blue450: '#157FE3',
  blue600: '#0F68CC',
  black: '#000000',
  white: '#FFFFFF',
  offWhite: '#FDFDFD',
  ink900: '#010101',
  ink850: '#161616',
  ink800: '#191919',
  ink700: '#212529',
  gray900: '#373737',
  gray800: '#454545',
  gray750: '#575757',
  gray760: '#5B5B5B',
  gray700: '#707070',
  gray650: '#757575',
  gray625: '#7D7D7D',
  gray600: '#818181',
  gray500: '#949494',
  gray475: '#959595',
  gray450: '#9C9C9C',
  gray400: '#B7B7B7',
  gray425: '#B5B5B5',
  gray350: '#CACACA',
  gray320: '#DBDBDB',
  gray300: '#D9D9D9',
  gray250: '#E6E6E6',
  gray225: '#E9E9E9',
  gray330: '#CDCDCD',
  slate300: '#CED4DA',
  amber500: '#EF9A0B',
  orange500: '#FF8A1F',
  orange50: '#FAEEE2',
  orange600: '#D96A00',
  orange25: '#FFF4EA',
  gray200: '#E3E3E3',
  gray100: '#F2F2F2',
  gray125: '#EEEEEE',
  gray75: '#F5F5F5',
  gray50: '#F8F9FA',
  green600: '#00913C',
  green500: '#00C261',
  green50: '#E8F5EC',
  lime700: '#589800',
  lime300: '#BBEF74',
  lime100: '#E8FFCA',
  lime50: '#F5FBED',
  red600: '#D92D20',
  red500: '#FF0000',
  red50: '#FDEEEC',
} as const;

export const colors = {
  /** Brand / primary actions */
  primary: palette.blue500,
  /** Soft brand tint behind icons (e.g. the Face ID badge) */
  primarySurface: palette.blue50,
  onPrimary: palette.white,

  /** Backgrounds */
  background: palette.white,
  /** Home / wallet canvas (Figma: #FDFDFD) */
  canvas: palette.offWhite,
  /** Input fields and option rows */
  surface: palette.gray50,
  /** Secondary button fill */
  surfaceSecondary: palette.gray100,
  /** Pill actions, keypad keys, word index badges, grouped rows */
  surfaceMuted: palette.gray75,
  /** Icon badge on muted surfaces */
  surfaceIcon: palette.gray200,
  /** Switch track when off (Figma "Salvar destinatário?") */
  switchOff: palette.gray350,
  /** Small round close button on a gray card (setup banner) */
  surfaceClose: palette.gray125,
  /** Selected chart-period pill (Figma #212529) */
  surfaceInverse: palette.ink700,
  /** Selected tab pill */
  surfaceSelected: palette.gray250,
  /** Round icon backdrop inside grouped rows */
  surfaceIconSoft: 'rgba(180,180,180,0.23)',
  /** Dimmed backdrop behind sheets */
  overlay: 'rgba(0,0,0,0.2)',
  /** Translucent fill for floating glass bars (fallback when no Liquid Glass) */
  glassFill: 'rgba(255,255,255,0.44)',
  /** Lighter glass fill for cards in content (setup banner) */
  glassFillSubtle: 'rgba(255,255,255,0.24)',
  /** White glass that stays light over dark backdrops (sheet close button) */
  glassTintLight: 'rgba(255,255,255,0.72)',
  /** Bottom glow behind the tab bar */
  tabBarGlow: 'rgba(31,117,215,0.22)',
  /** Currency chip inside amount cards */
  chip: 'rgba(255,255,255,0.56)',
  /** Round swap button between amount cards */
  swapButton: 'rgba(139,139,139,0.2)',
  /** Flag backdrop in summary rows */
  flagBackdrop: 'rgba(242,242,242,0.56)',
  /** Hairline between summary rows */
  divider: palette.gray225,
  /** Sheet grabber */
  grabber: palette.gray300,

  /** Text */
  textPrimary: palette.black,
  /** Row titles in lists (Figma #010101 / #161616) */
  textStrong: palette.ink900,
  textTitle: palette.ink850,
  /** Large balance figure */
  textBalance: palette.ink800,
  textSecondary: palette.gray500,
  /** Screen subtitles (Figma uses a slightly lighter gray than textSecondary) */
  textTertiary: palette.gray450,
  /** "Saldo total" label */
  textMuted: palette.gray600,
  /** Secondary line in list rows (time, fiat value) */
  textRowSecondary: palette.gray625,
  /** "Ver todas" */
  textSeeAll: palette.gray650,
  /** Inactive tab icons */
  textInactive: palette.gray475,
  /** Inactive / de-emphasized large text */
  textDisabled: palette.gray400,
  /** Empty amount placeholder ("R$ 0") */
  textFaint: palette.gray425,
  /** Legal small print under primary actions */
  textLegal: palette.gray330,
  textInput: palette.gray900,
  textPlaceholder: palette.gray700,

  /** Inline text actions ("Reenviar") */
  textLink: palette.gray800,
  /** Labels on pill actions ("Copiar", "Visualizar") */
  textAction: palette.gray750,
  /** Unselected text tabs ("Sobre" on the coin detail) */
  textTabInactive: palette.slate300,
  /** Search field placeholder/icon ("Buscar transações") */
  textSearch: palette.gray760,

  /** Feedback */
  success: palette.green600,
  /** Faint fill behind success states (e.g. "Verificado" chip). */
  successSurface: palette.green50,
  /** Not in Figma yet — used for invalid code / taken username. */
  danger: palette.red600,
  /** Faint fill behind error states. */
  dangerSurface: palette.red50,

  /** Money movement */
  positive: palette.lime700,
  positiveSurface: palette.lime100,
  positiveBadge: palette.lime300,
  incoming: palette.green500,
  incomingSurface: palette.lime50,
  outgoing: palette.red500,
  outgoingSurface: 'rgba(255,0,0,0.07)',
  pending: palette.amber500,
  /** Setup progress gauge on the Home banner: done part and track */
  setupProgress: palette.orange500,
  setupProgressTrack: palette.orange50,
  /** Next setup step in the checklist sheet: fill, outline/badge, text */
  setupNextSurface: palette.orange25,
  setupNextAccent: palette.orange500,
  setupNextText: palette.orange600,
  pendingSurface: 'rgba(239,154,11,0.15)',

  /** Controls */
  borderFocus: palette.blue500,
  indicatorActive: palette.blue500,
  indicatorInactive: palette.gray300,
  pinDotEmpty: palette.gray320,
  progressTrack: palette.gray350,
  /** Figma uses a slightly different blue for the step progress fill. */
  progressFill: palette.blue450,
} as const;

export type ColorToken = keyof typeof colors;

/**
 * Brand gradients (light → deep blue). `brand` matches the Uno mascot's
 * sphere, so loaders and the mascot read as one family.
 */
export const gradients = {
  brand: [palette.blue300, palette.blue400, palette.blue450, palette.blue600],
} as const;
