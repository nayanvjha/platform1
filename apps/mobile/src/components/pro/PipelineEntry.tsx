import { router } from 'expo-router';
import { View } from 'react-native';
import { ListRow } from '@/components/Display';
import { space } from '@/theme';

/** HZ-10: the way into the leads pipeline from the professional Home (behind `mvx_pro_pipeline`). */
export function PipelineEntry() {
  return (
    <View style={{ paddingHorizontal: space[16] }}>
      <ListRow
        title="Leads"
        supporting="Your requests by stage, with who is waiting for a reply."
        onPress={() => router.push('/pro/pipeline')}
      />
    </View>
  );
}
