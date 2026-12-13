import { formatMm, parseLength } from '@tatva/design';
import { useState } from 'react';
import { TextField } from '@/components/TextField';

/**
 * A length field that takes "1200", "120 cm" or "4 ft" and commits on blur or Done. Shared by the
 * room designer (10 to 20,000 mm) and the plan editor's piece sheet (AHS-P08.3, which passes the
 * engine's own furniture range and says the range in words).
 */
export function SizeField({
  label,
  value,
  disabled,
  onCommit,
  minMm = 10,
  maxMm = 20_000,
  errorText = 'Enter a size like 1200, 120 cm or 4 ft',
  testID,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onCommit: (mm: number) => void;
  minMm?: number;
  maxMm?: number;
  errorText?: string;
  testID?: string;
}) {
  const [text, setText] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    const mm = parseLength(text);
    if (mm === null || mm < minMm || mm > maxMm) {
      setError(errorText);
      return;
    }
    setError(null);
    if (mm !== value) onCommit(mm);
  };
  return (
    <TextField
      label={label}
      value={text}
      onChangeText={setText}
      onBlur={commit}
      onSubmitEditing={commit}
      helper={formatMm(value, true)}
      error={error}
      disabled={disabled}
      returnKeyType="done"
      testID={testID ?? `size-${label.toLowerCase()}`}
    />
  );
}
