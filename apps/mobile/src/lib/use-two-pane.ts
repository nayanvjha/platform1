import { useWindowDimensions } from 'react-native';
import { size } from '@/theme';

/** SMC-06 (F-72): room for a list beside its detail, or a panel beside the canvas: 768 and wider. */
export const useTwoPane = (): boolean => useWindowDimensions().width >= size.tabletMin;

/** The narrower side, in points: wide enough for two board covers and for a comment. */
export const SIDE_PANE = 360;
