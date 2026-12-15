import { Redirect } from 'expo-router';

/**
 * SMC-16 (doc 19 section 3a.4): the centre Create tab. Pressing it opens the Create sheet from the
 * tabs layout and never focuses this route; a link straight to it goes to the first tab.
 */
export default function CreateTab() {
  return <Redirect href="/" />;
}
