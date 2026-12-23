import {
  AdminAiRuleList,
  AdminAiSpend,
  AdminCatalogueSupplierList,
  AdminFeatureStatus,
  AdminGeometryHealth,
  AdminJobFailureList,
  AdminKnowledgeList,
  AdminProjectRecord,
  AdminQueues,
  AdminSupplierMemberList,
  AdminSupplierProfile,
  CreditBalance,
  CreditLedgerPage,
  CreditPriceList,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { SAMPLES as S } from '../../../e2e/stub-console';

/** The stub's console samples must match the contracts, or a page shows its error state instead. */
describe('console samples in the e2e stub', () => {
  it.each([
    ['prices', CreditPriceList, S.prices],
    ['balance', CreditBalance, S.memberCredits.balance],
    ['ledger', CreditLedgerPage, S.memberCredits.ledger],
    ['queues', AdminQueues, S.queues],
    ['failed jobs', AdminJobFailureList, S.jobFailures],
    ['geometry', AdminGeometryHealth, S.geometry],
    ['spend', AdminAiSpend, S.spend],
    ['rules', AdminAiRuleList, S.rules],
    ['knowledge', AdminKnowledgeList, S.knowledge],
    ['features', AdminFeatureStatus, S.features],
    ['suppliers', AdminCatalogueSupplierList, S.suppliers],
    ['supplier members', AdminSupplierMemberList, S.supplierMembers],
    ['supplier profile', AdminSupplierProfile, S.supplierProfile],
    ['job', AdminProjectRecord, S.job],
  ])('%s', (_name, schema, sample) => {
    const r = schema.safeParse(sample);
    expect(r.success ? [] : r.error.issues).toEqual([]);
  });
});
