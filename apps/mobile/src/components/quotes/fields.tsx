import {
  LINE_TAX_CHOICES,
  numberFromText,
  paiseAsText,
  paiseFromText,
  PRICING_METHOD_TEXT,
  QUOTATION_UNIT_LABEL,
  type PricedDraftLine,
  type PricingMethod,
  type QuotationUnit,
} from '@tatva/contracts';
import { useState } from 'react';
import { Select } from '../Select';
import { TextField } from '../TextField';

/** A typed figure. What cannot be read stays on screen, is said to be wrong, and is not kept. */
export function FigureField<T>({
  label,
  value,
  read,
  onChange,
  testID,
}: {
  label: string;
  value: string;
  read: (typed: string) => T | null;
  onChange: (next: T) => void;
  testID?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const wrong = typed !== null && typed.trim() !== '' && read(typed) === null;
  return (
    <TextField
      label={label}
      value={typed ?? value}
      keyboardType="decimal-pad"
      selectTextOnFocus
      testID={testID}
      error={wrong ? 'Enter a number, for example 1250.50.' : null}
      onChangeText={(t) => {
        setTyped(t);
        const next = read(t);
        if (next !== null) onChange(next);
      }}
      onBlur={() => {
        if (!wrong) setTyped(null);
      }}
    />
  );
}

export const RupeesField = ({
  label,
  paise,
  onChange,
  testID,
}: {
  label: string;
  paise: number;
  onChange: (paise: number) => void;
  testID?: string;
}) => (
  <FigureField
    label={label}
    value={paise === 0 ? '' : paiseAsText(paise)}
    read={paiseFromText}
    onChange={onChange}
    testID={testID}
  />
);

export const NumberField = ({
  label,
  value,
  max,
  onChange,
  testID,
}: {
  label: string;
  value: number | null;
  max: number;
  onChange: (n: number) => void;
  testID?: string;
}) => (
  <FigureField
    label={label}
    value={value ? String(value) : ''}
    read={(t) => {
      const n = numberFromText(t);
      return n !== null && n <= max ? n : null;
    }}
    onChange={onChange}
    testID={testID}
  />
);

export const unitsFor = (m: PricingMethod): QuotationUnit[] =>
  m === 'area'
    ? ['sq_ft', 'sq_m']
    : m === 'lump_sum'
      ? ['lot']
      : (Object.keys(QUOTATION_UNIT_LABEL) as QuotationUnit[]);

export const MethodSelect = ({
  value,
  onChange,
}: {
  value: PricingMethod;
  onChange: (m: PricingMethod) => void;
}) => (
  <Select
    label="How it is priced"
    value={value}
    options={Object.entries(PRICING_METHOD_TEXT).map(([k, label]) => ({ value: k, label }))}
    onChange={(v) => onChange(v as PricingMethod)}
  />
);

export const UnitSelect = ({
  method,
  value,
  onChange,
}: {
  method: PricingMethod;
  value: QuotationUnit;
  onChange: (u: QuotationUnit) => void;
}) => (
  <Select
    label="Unit"
    value={value}
    options={unitsFor(method).map((u) => ({ value: u, label: QUOTATION_UNIT_LABEL[u] }))}
    onChange={(v) => onChange(v as QuotationUnit)}
  />
);

export const TaxSelect = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => (
  <Select
    label="GST"
    value={value || null}
    placeholder="Choose the GST rate"
    options={LINE_TAX_CHOICES.filter((c) => c.value).map((c) => ({ ...c }))}
    onChange={onChange}
  />
);

export function DiscountFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: PricedDraftLine['discount'];
  onChange: (d: PricedDraftLine['discount']) => void;
}) {
  return (
    <>
      <Select
        label={label}
        value={value?.kind ?? 'none'}
        options={[
          { value: 'none', label: 'No discount' },
          { value: 'percent', label: 'Percent' },
          { value: 'fixed', label: 'Rupees' },
        ]}
        onChange={(v) =>
          onChange(
            v === 'percent'
              ? { kind: 'percent', percent: 0 }
              : v === 'fixed'
                ? { kind: 'fixed', amount_paise: 0 }
                : null,
          )
        }
      />
      {value?.kind === 'percent' ? (
        <NumberField
          key="percent"
          label="Discount (%)"
          value={value.percent}
          max={100}
          onChange={(percent) => onChange({ kind: 'percent', percent })}
        />
      ) : value?.kind === 'fixed' ? (
        <RupeesField
          key="fixed"
          label="Discount in rupees"
          paise={value.amount_paise}
          onChange={(amount_paise) => onChange({ kind: 'fixed', amount_paise })}
        />
      ) : null}
    </>
  );
}
