import { gql } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { TRANSACTION_REFETCH_QUERIES } from '../transactions/transactions.service';

/**
 * Settings → Clean up (pika-v2 utilities/cleanup): likely duplicate transactions and
 * categories that are rarely used or mean the same thing. Results are JSON, so plain
 * documents (no codegen) lose nothing.
 */

type Named = { id: string; name: string };

export type DuplicateItem = {
  id: string;
  title: string;
  amount: string;
  date: string;
  type: string;
  /** 'sms' = bank SMS or statement import; 'hand' = typed in. */
  source: 'sms' | 'hand';
  account: Named | null;
  toAccount: Named | null;
  category: (Named & { icon: string | null; color: string | null; bgColor: string | null }) | null;
  person: Named | null;
  tags: number;
  note: string | null;
  externalRef: string | null;
};

export type DuplicateGroup = {
  key: string;
  reason: 'reference' | 'same-time' | 'sms-and-hand' | 'similar-title';
  items: DuplicateItem[];
};

export type CleanupCategory = {
  id: string;
  name: string;
  type: string;
  icon: string | null;
  color: string | null;
  bgColor: string | null;
  parent: Named | null;
  count: number;
  lastUsed: string | null;
};

export type CategoryCleanup = {
  similar: { from: CleanupCategory; into: CleanupCategory; score: number }[];
  unused: (CleanupCategory & { reason: 'never-used' | 'not-recent' | 'rarely-used'; canDelete: boolean })[];
};

const DuplicateGroupsDocument = gql`
  query DuplicateGroups {
    duplicateGroups
  }
`;

const CategoryCleanupDocument = gql`
  query CategoryCleanup {
    categoryCleanup
  }
`;

const MergeDuplicatesDocument = gql`
  mutation MergeDuplicates($keep: String!, $remove: [String!]!) {
    mergeDuplicates(keep: $keep, remove: $remove)
  }
`;

const DismissDuplicatesDocument = gql`
  mutation DismissDuplicates($ids: [String!]!) {
    dismissDuplicates(ids: $ids)
  }
`;

const MergeCategoriesDocument = gql`
  mutation MergeCategories($from: String!, $into: String!) {
    mergeCategories(from: $from, into: $into)
  }
`;

const KeepCategoriesDocument = gql`
  mutation KeepCategories($ids: [String!]!) {
    keepCategories(ids: $ids)
  }
`;

export const useDuplicateGroups = () => {
  const { data, loading, error, refetch } = useQuery<{ duplicateGroups: DuplicateGroup[] }>(DuplicateGroupsDocument, {
    fetchPolicy: 'cache-and-network',
  });
  return { groups: data?.duplicateGroups ?? [], loading, error, refetch };
};

export const useCategoryCleanup = () => {
  const { data, loading, error, refetch } = useQuery<{ categoryCleanup: CategoryCleanup }>(CategoryCleanupDocument, {
    fetchPolicy: 'cache-and-network',
  });
  return { cleanup: data?.categoryCleanup ?? null, loading, error, refetch };
};

export const useDuplicateActions = () => {
  const [merge] = useMutation(MergeDuplicatesDocument, {
    refetchQueries: [...TRANSACTION_REFETCH_QUERIES, 'DuplicateGroups'],
    awaitRefetchQueries: true,
  });
  const [dismiss] = useMutation(DismissDuplicatesDocument, { refetchQueries: ['DuplicateGroups'], awaitRefetchQueries: true });
  return {
    /** Keeps `keep`; the others go to the trash after anything useful is copied over. */
    mergeDuplicates: (keep: string, remove: string[]) => merge({ variables: { keep, remove } }),
    /** "Not duplicates": never offer these together again. */
    dismissDuplicates: (ids: string[]) => dismiss({ variables: { ids } }),
  };
};

export const useCategoryCleanupActions = () => {
  const [merge] = useMutation(MergeCategoriesDocument, {
    refetchQueries: [...TRANSACTION_REFETCH_QUERIES, 'GetCategories', 'CategoryCleanup'],
    awaitRefetchQueries: true,
  });
  const [keep] = useMutation(KeepCategoriesDocument, { refetchQueries: ['CategoryCleanup'], awaitRefetchQueries: true });
  return {
    /** Moves everything in `from` to `into`, then deletes `from`. */
    mergeCategories: (from: string, into: string) => merge({ variables: { from, into } }),
    /** One id: keep a rarely used category; two: a suggested pair stays separate. */
    keepCategories: (ids: string[]) => keep({ variables: { ids } }),
  };
};
