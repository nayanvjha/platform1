import { Button } from '../../Button';
import { ASSIST } from './assist-copy';

/** MB-08 FR-1: the way into Tatva AI suggestions from a page with nothing on it yet. */
export function SuggestHere({ onPress }: { onPress: () => void }) {
  return (
    <Button
      variant="secondary"
      fullWidth={false}
      label={ASSIST.title}
      onPress={onPress}
      testID="empty-suggest"
    />
  );
}
