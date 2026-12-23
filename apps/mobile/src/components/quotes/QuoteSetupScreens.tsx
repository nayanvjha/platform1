import {
  GST_STATES,
  lineTaxFrom,
  lineTaxValue,
  QUOTATION_UNIT_LABEL,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  QuoteProfilePut,
  stateCodeFromGstin,
  type PricingMethod,
  type QuotationUnit,
  type RateLibrary,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { proQuoteApi } from '@/lib/quotes';
import { space } from '@/theme';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { BottomSheet, useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Select } from '../Select';
import { DeniedPanel, ErrorState, Skeleton } from '../states/StateKit';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { MethodSelect, RupeesField, TaxSelect, unitsFor, UnitSelect } from './fields';

const back = () => (router.canGoBack() ? router.back() : router.replace('/pro/quotes'));
const failure = (e: unknown) =>
  e instanceof ApiError && e.code === 'BLOCKED_TEXT'
    ? 'Remove phone numbers and links from the names and descriptions.'
    : e instanceof ApiError && e.status === 409
      ? 'That name is already used here.'
      : 'That could not be saved. Try again.';

const EMPTY: QuoteProfilePut = {
  business_name: '',
  address: '',
  state_code: null,
  gstin: null,
  phone: null,
  email: null,
  logo_file_id: null,
  number_prefix: 'QT',
  default_terms: '',
  payment_instructions: '',
};
const WRONG: Record<string, string> = {
  business_name: 'Enter the business name.',
  gstin: 'Check the GSTIN: 15 letters and numbers.',
  phone: 'Check the phone number.',
  email: 'Check the email address.',
  number_prefix: 'Use 1 to 10 letters, numbers or hyphens.',
};

/** INT-05 FR-1 (switch `quotation_studio`): the business details printed on every quote. */
export function QuoteDetailsScreen() {
  const on = featureOn(useFeatures(), 'quotation_studio');
  const { data, error, reload } = useLoad(() => proQuoteApi.profile(), 'quote-profile');
  if (on && data) return <Details first={data.profile ?? EMPTY} />;
  return (
    <PushedScreen title={B.details} onBack={back}>
      {!on ? (
        <DeniedPanel onBack={back} />
      ) : error ? (
        <ErrorState title={B.details} message={Q.loadFailed} onRetry={reload} />
      ) : (
        <Skeleton preset="lines" lines={8} />
      )}
    </PushedScreen>
  );
}

function Details({ first }: { first: QuoteProfilePut }) {
  const toast = useToast();
  const offline = useIsOffline();
  const [p, setP] = useState(first);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const extras = useLoad(() => proQuoteApi.extras(), 'quote-logo');
  const logo = extras.data?.logo?.file_id ?? first.logo_file_id;
  const gstin = p.gstin?.trim().toUpperCase() || null;
  // The first two digits of a GSTIN are its state, so the two can never disagree.
  const gstState = stateCodeFromGstin(gstin);
  const set =
    (k: keyof QuoteProfilePut, orNull = false) =>
    (v: string) =>
      setP({ ...p, [k]: orNull && !v.trim() ? null : v });
  const save = async () => {
    const parsed = QuoteProfilePut.safeParse({
      ...p,
      gstin,
      number_prefix: p.number_prefix.trim().toUpperCase(),
      state_code: gstState ?? p.state_code,
    });
    setFailed(null);
    if (!parsed.success)
      return setWrong(
        Object.fromEntries(
          parsed.error.issues.map((i) => {
            const k = String(i.path[0]);
            return [k, WRONG[k] ?? 'Check this.'];
          }),
        ),
      );
    setWrong({});
    setBusy(true);
    try {
      await proQuoteApi.saveProfile(parsed.data);
      toast(B.saved);
      back();
    } catch (e) {
      setFailed(failure(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PushedScreen
      title={B.details}
      onBack={back}
      footer={
        <Button
          label="Save"
          loading={busy}
          disabled={offline}
          reason={offline ? 'You are offline.' : undefined}
          onPress={() => void save()}
        />
      }
    >
      <View style={styles.form}>
        <Text variant="body" tone="secondary">
          {B.detailsHelp}
        </Text>
        {failed || Object.keys(wrong).length ? (
          <Text variant="body" tone="danger" accessibilityRole="alert">
            {failed ?? 'Some details need another look.'}
          </Text>
        ) : null}
        <TextField
          label="Business name"
          value={p.business_name}
          maxLength={120}
          error={wrong.business_name}
          onChangeText={set('business_name')}
        />
        <TextField
          label="Address"
          multiline
          value={p.address}
          maxLength={400}
          onChangeText={set('address')}
        />
        <TextField
          label="GSTIN"
          optional
          helper="Leave empty if you are not registered."
          value={p.gstin ?? ''}
          maxLength={15}
          autoCapitalize="characters"
          error={wrong.gstin}
          onChangeText={set('gstin', true)}
        />
        <Select
          label="State"
          value={gstState ?? p.state_code}
          disabled={gstState !== null}
          helper={gstState ? 'Taken from your GSTIN.' : undefined}
          options={Object.entries(GST_STATES).map(([value, label]) => ({ value, label }))}
          onChange={set('state_code')}
        />
        <TextField
          label="Business phone"
          optional
          helper="Printed on the quote."
          keyboardType="phone-pad"
          value={p.phone ?? ''}
          maxLength={20}
          error={wrong.phone}
          onChangeText={set('phone', true)}
        />
        <TextField
          label="Business email"
          optional
          helper="Printed on the quote."
          keyboardType="email-address"
          autoCapitalize="none"
          value={p.email ?? ''}
          maxLength={200}
          error={wrong.email}
          onChangeText={set('email', true)}
        />
        <TextField
          label="Quote number starts with"
          helper="For example QT gives QT/2026-27/0001."
          value={p.number_prefix}
          maxLength={10}
          autoCapitalize="characters"
          error={wrong.number_prefix}
          onChangeText={set('number_prefix')}
        />
        {logo ? (
          <Checkbox
            label={B.logo}
            checked={p.logo_file_id !== null}
            onChange={() => setP({ ...p, logo_file_id: p.logo_file_id === null ? logo : null })}
          />
        ) : null}
        <TextField
          label="Terms printed on each quote"
          optional
          multiline
          value={p.default_terms}
          maxLength={4000}
          onChangeText={set('default_terms')}
        />
        <TextField
          label="How your client pays you, outside Tatva"
          optional
          multiline
          value={p.payment_instructions}
          maxLength={1000}
          onChangeText={set('payment_instructions')}
        />
      </View>
    </PushedScreen>
  );
}

interface ItemForm {
  /** The item being changed; null while one is added. */
  id: string | null;
  room_id: string;
  name: string;
  description: string;
  pricing_method: PricingMethod;
  unit: QuotationUnit;
  rate_paise: number;
  tax: string;
}
type Sheet = { kind: 'item'; form: ItemForm } | { kind: 'types' | 'rooms'; name: string } | null;

/** INT-05 FR-2 (switch `quotation_studio`): the professional's own project types, rooms and items. */
export function RateLibraryScreen() {
  const on = featureOn(useFeatures(), 'quotation_studio');
  const { data, error, reload } = useLoad(() => proQuoteApi.rates(), 'rate-library');
  return (
    <PushedScreen title={B.rates} onBack={back}>
      {!on ? (
        <DeniedPanel onBack={back} />
      ) : data ? (
        <Rates library={data} onChanged={reload} />
      ) : error ? (
        <ErrorState title={B.rates} message={Q.loadFailed} onRetry={reload} />
      ) : (
        <Skeleton preset="lines" lines={8} />
      )}
    </PushedScreen>
  );
}

function Rates({ library, onChanged }: { library: RateLibrary; onChanged: () => void }) {
  const offline = useIsOffline();
  const types = library.project_types.filter((t) => !t.archived);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const type = types.find((t) => t.id === typeId) ?? types[0];
  const write = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await work();
      setSheet(null);
      onChanged();
    } catch (e) {
      setFailed(failure(e));
    } finally {
      setBusy(false);
    }
  };
  const open = (s: Sheet) => {
    setFailed(null);
    setSheet(s);
  };
  const saveItem = (f: ItemForm) => {
    if (!f.name.trim()) return setFailed('Enter the item name.');
    if (f.rate_paise === 0) return setFailed('Enter the rate in rupees, for example 1250.');
    const body = {
      name: f.name.trim(),
      description: f.description.trim(),
      pricing_method: f.pricing_method,
      unit: f.unit,
      rate_paise: f.rate_paise,
      ...lineTaxFrom(f.tax),
    };
    void write(() =>
      f.id
        ? proQuoteApi.changeRate('items', f.id, body)
        : proQuoteApi.addRate('items', {
            ...body,
            room_id: f.room_id,
            category: '',
            material_spec: '',
            labour_spec: '',
            sort_order: 0,
          }),
    );
  };
  const problem = failed ? (
    <Text variant="body" tone="danger" accessibilityRole="alert">
      {failed}
    </Text>
  ) : null;
  const form = sheet?.kind === 'item' ? sheet.form : null;
  const set = (next: Partial<ItemForm>) =>
    form && setSheet({ kind: 'item', form: { ...form, ...next } });
  const naming = sheet && sheet.kind !== 'item' ? sheet : null;
  return (
    <View style={styles.form}>
      <Text variant="body" tone="secondary">
        {B.ratesHelp}
      </Text>
      {type ? (
        <Select
          label="Project type"
          value={type.id}
          options={types.map((t) => ({ value: t.id, label: t.name }))}
          onChange={setTypeId}
        />
      ) : null}
      {sheet ? null : problem}
      <Button
        label="Add a project type"
        variant="tertiary"
        onPress={() => open({ kind: 'types', name: '' })}
      />
      {(type?.rooms ?? [])
        .filter((r) => !r.archived)
        .map((r) => (
          <View key={r.id} style={styles.room}>
            <Text variant="title3" accessibilityRole="header">
              {r.name}
            </Text>
            {r.items
              .filter((i) => !i.archived)
              .map((i) => (
                <Button
                  key={i.id}
                  label={`${i.name}, ${i.rate.display} per ${QUOTATION_UNIT_LABEL[i.unit]}`}
                  accessibilityHint="Opens the item to change it"
                  variant="secondary"
                  onPress={() =>
                    open({
                      kind: 'item',
                      form: {
                        id: i.id,
                        room_id: r.id,
                        name: i.name,
                        description: i.description,
                        pricing_method: i.pricing_method,
                        unit: i.unit,
                        rate_paise: i.rate_paise,
                        tax: lineTaxValue(i),
                      },
                    })
                  }
                />
              ))}
            <Button
              label="Add an item"
              accessibilityLabel={`Add an item to ${r.name}`}
              variant="tertiary"
              onPress={() =>
                open({
                  kind: 'item',
                  form: {
                    id: null,
                    room_id: r.id,
                    name: '',
                    description: '',
                    pricing_method: 'unit',
                    unit: 'nos',
                    rate_paise: 0,
                    tax: '',
                  },
                })
              }
            />
            <Button
              label={`Archive ${r.name}`}
              variant="tertiary"
              disabled={busy || offline}
              onPress={() =>
                void write(() => proQuoteApi.changeRate('rooms', r.id, { archived: true }))
              }
            />
          </View>
        ))}
      {type ? (
        <Button
          label="Add a room"
          variant="secondary"
          onPress={() => open({ kind: 'rooms', name: '' })}
        />
      ) : null}

      <BottomSheet
        visible={form !== null}
        onClose={() => setSheet(null)}
        title={form?.id ? 'Change the item' : 'Add an item'}
        footer={
          <Button
            label="Save the item"
            loading={busy}
            disabled={offline}
            reason={offline ? 'You are offline.' : undefined}
            onPress={() => form && saveItem(form)}
          />
        }
      >
        {form ? (
          <View style={styles.form}>
            {problem}
            <TextField
              label="Item"
              value={form.name}
              maxLength={120}
              onChangeText={(name) => set({ name })}
            />
            <TextField
              label="Description"
              optional
              value={form.description}
              maxLength={500}
              onChangeText={(description) => set({ description })}
            />
            <MethodSelect
              value={form.pricing_method}
              onChange={(m) => {
                const units = unitsFor(m);
                set({
                  pricing_method: m,
                  unit: units.includes(form.unit) ? form.unit : units[0]!,
                });
              }}
            />
            <UnitSelect
              method={form.pricing_method}
              value={form.unit}
              onChange={(unit) => set({ unit })}
            />
            <RupeesField
              label="Rate in rupees"
              paise={form.rate_paise}
              onChange={(rate_paise) => set({ rate_paise })}
            />
            <TaxSelect value={form.tax} onChange={(tax) => set({ tax })} />
            {form.id ? (
              <Button
                label={`Archive ${form.name}`}
                variant="tertiary"
                disabled={busy || offline}
                onPress={() =>
                  void write(() => proQuoteApi.changeRate('items', form.id!, { archived: true }))
                }
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
      <BottomSheet
        visible={naming !== null}
        onClose={() => setSheet(null)}
        title={naming?.kind === 'types' ? 'Add a project type' : 'Add a room'}
        footer={
          <Button
            label="Add"
            loading={busy}
            disabled={offline || !naming?.name.trim()}
            onPress={() =>
              naming &&
              void write(() =>
                proQuoteApi.addRate(naming.kind, {
                  name: naming.name.trim(),
                  ...(naming.kind === 'rooms' ? { project_type_id: type!.id } : {}),
                }),
              )
            }
          />
        }
      >
        {naming ? (
          <View style={styles.form}>
            {problem}
            <TextField
              label="Name"
              value={naming.name}
              maxLength={60}
              onChangeText={(name) => setSheet({ ...naming, name })}
            />
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: space[16] },
  room: { gap: space[8], marginTop: space[8] },
});
