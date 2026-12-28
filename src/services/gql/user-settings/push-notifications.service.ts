import { gql, type TypedDocumentNode } from '@apollo/client/core';
import { useMutation, useQuery } from '@apollo/client/react';

/**
 * user-settings.pushNotifications: which server pushes this user gets (all on by
 * default). Kept out of the shared UserSettingsFields fragment and written by hand (not
 * codegen): a server from before push has no such field, and asking for it there would
 * break every screen that reads settings; here only the Notifications screen notices.
 * Move it into user-settings.gql once every server has it.
 */
export type PushPrefs = {
  digest: boolean;
  bills: boolean;
  balance: boolean;
  weekly: boolean;
  transactions: boolean;
};

export type PushPrefKey = keyof PushPrefs;

type PushPrefsDoc = {
  id: string;
  pushNotifications: { [K in PushPrefKey]?: boolean | null } | null;
};

const FIELDS = `
  id
  pushNotifications {
    digest
    bills
    balance
    weekly
    transactions
  }
`;

const GetPushPrefsDocument: TypedDocumentNode<
  { UserSettings: { docs: PushPrefsDoc[] } | null },
  { userId?: unknown }
> = gql`
  query GetPushNotificationSettings($userId: JSON) {
    UserSettings(limit: 1, where: { user: { equals: $userId } }) {
      docs {
        ${FIELDS}
      }
    }
  }
`;

const UpdatePushPrefsDocument: TypedDocumentNode<
  { updateUserSetting: PushPrefsDoc | null },
  { id: string; data: { pushNotifications: PushPrefs } }
> = gql`
  mutation UpdatePushNotificationSettings($id: String!, $data: mutationUserSettingUpdateInput!) {
    updateUserSetting(id: $id, data: $data) {
      ${FIELDS}
    }
  }
`;

export const DEFAULT_PUSH_PREFS: PushPrefs = {
  digest: true,
  bills: true,
  balance: true,
  weekly: true,
  transactions: true,
};

function withDefaults(raw: PushPrefsDoc['pushNotifications']): PushPrefs {
  const out = { ...DEFAULT_PUSH_PREFS };
  for (const key of Object.keys(out) as PushPrefKey[]) {
    const v = raw?.[key];
    if (typeof v === 'boolean') out[key] = v;
  }
  return out;
}

export const usePushPrefs = (userId?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GetPushPrefsDocument, {
    variables: userId ? { userId } : undefined,
    skip: !userId,
    fetchPolicy: 'cache-and-network',
  });
  const doc = data?.UserSettings?.docs?.[0];
  return {
    id: doc?.id ?? null,
    prefs: doc ? withDefaults(doc.pushNotifications) : null,
    /** The query failed: most likely a server from before push notifications. */
    unsupported: !!error && !doc,
    loading,
    refetch,
  };
};

export const useUpdatePushPrefs = () => {
  const [mutate, { loading }] = useMutation(UpdatePushPrefsDocument);
  return {
    updatePushPrefs: (id: string, prefs: PushPrefs) => mutate({ variables: { id, data: { pushNotifications: prefs } } }),
    loading,
  };
};
