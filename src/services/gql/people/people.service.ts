import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import {
  GetPersonDocument,
  GetPeopleDocument,
  CreatePersonDocument,
  UpdatePersonDocument,
  DeletePersonDocument,
  PersonStatementDocument,
  type PersonFieldsFragment,
  type GetPeopleQuery,
  type GetPeopleQueryVariables,
  type CreatePersonMutationVariables,
  type UpdatePersonMutationVariables,
} from '../types/graphql';

export const useGetPeople = (variables?: GetPeopleQueryVariables) => {
  const { data, loading, error, refetch } = useQuery(GetPeopleDocument, {
    variables,
    fetchPolicy: 'cache-and-network',
  });

  return {
    data: data?.People as GetPeopleQuery['People'] | undefined,
    people: data?.People?.docs as PersonFieldsFragment[] | undefined,
    loading,
    error,
    refetch,
  };
};

export const useGetPerson = (id: string) => {
  const { data, loading, error, refetch } = useQuery(GetPersonDocument, {
    variables: { id },
    skip: !id,
    fetchPolicy: 'cache-and-network',
  });

  return {
    data: data?.Person as PersonFieldsFragment | null | undefined,
    loading,
    error,
    refetch,
  };
};

export const useCreatePerson = () => {
  const [createPerson, { data, loading, error }] = useMutation(
    CreatePersonDocument,
    { refetchQueries: ['GetPeople'] },
  );

  return {
    createPerson: (variables: CreatePersonMutationVariables) =>
      createPerson({ variables }),
    data: data?.createPerson as PersonFieldsFragment | null | undefined,
    loading,
    error,
  };
};

export const useUpdatePerson = () => {
  const [updatePerson, { data, loading, error }] = useMutation(
    UpdatePersonDocument,
    { refetchQueries: ['GetPeople'] },
  );

  return {
    updatePerson: (variables: UpdatePersonMutationVariables) =>
      updatePerson({ variables }),
    data: data?.updatePerson as PersonFieldsFragment | null | undefined,
    loading,
    error,
  };
};

export const useDeletePerson = () => {
  const [deletePerson, { data, loading, error }] = useMutation(
    DeletePersonDocument,
    { refetchQueries: ['GetPeople'] },
  );

  return {
    deletePerson: (id: string) => deletePerson({ variables: { id } }),
    data: data?.deletePerson,
    loading,
    error,
  };
};

/** Fetches a person's statement for a date range (always fresh: it is shared with them). */
export const usePersonStatement = () => {
  const client = useApolloClient();
  return async (person: string, from: string | null, to: string | null) => {
    const { data } = await client.query({
      query: PersonStatementDocument,
      variables: { person, from, to },
      fetchPolicy: 'network-only',
    });
    return (data?.personStatement ?? null) as import('../../../lib/person-share').PersonStatement | null;
  };
};
