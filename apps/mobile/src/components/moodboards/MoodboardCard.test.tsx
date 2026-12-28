import { render, screen } from '@testing-library/react-native';
import type * as ReactNativeModule from 'react-native';
import type { MoodboardCard as Card } from '@/lib/moodboards';
import { MoodboardCard } from './MoodboardCard';

jest.mock('../canvas/CanvasImage', () => {
  const { View } = jest.requireActual<typeof ReactNativeModule>('react-native');
  return { CanvasImage: () => <View testID="cover-photo" /> };
});

it('a cover with the same photo twice draws all four tiles, without a repeated-key warning', () => {
  const warned = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const card = {
    kind: 'document',
    id: 'doc-1',
    key: 'doc-1',
    title: 'Living room',
    updatedAt: '2026-12-28T06:00:00.000Z',
    shared: false,
    preview: { file_ids: ['f1', 'f2', 'f1', 'f3'], swatches: [], tatva_ai: false },
  } as unknown as Card;
  render(<MoodboardCard card={card} onPress={() => undefined} />);
  expect(screen.getAllByTestId('cover-photo')).toHaveLength(4);
  expect(warned).not.toHaveBeenCalled();
  warned.mockRestore();
});
