import { useLocalSearchParams } from 'expo-router';
import { EstimateEditorScreen } from '@/components/project-record/EstimateEditorScreen';
import { QuoteBuilderScreen } from '@/components/quotes/QuoteBuilderScreen';
import { featureOn, useFeatures } from '@/lib/features';

/** PR-11 Estimate editor (PR-1, professional); the quote builder while `quotation_studio` is on. */
export default function RecordEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const quotes = featureOn(useFeatures(), 'quotation_studio');
  const Editor = quotes ? QuoteBuilderScreen : EstimateEditorScreen;
  return <Editor key={String(id)} id={String(id ?? '')} />;
}
