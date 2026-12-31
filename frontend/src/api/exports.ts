import type { ApplicationExport, CreateExportInput } from '@heron/shared';
import { mutationOptions, queryOptions } from '@tanstack/react-query';
import { request } from './client';

const EXPORTS_KEY = ['exports'];

/** How often the page asks how far a file is. */
const PROGRESS_POLL_MS = 2_000;

/** The newest exports of whoever is signed in. Asks again until all of them have finished. */
export const exportsQuery = queryOptions({
  queryKey: EXPORTS_KEY,
  queryFn: ({ signal }) => request<ApplicationExport[]>('GET', '/api/exports', { signal }),
  refetchInterval: ({ state: { data } }) =>
    data?.some(({ status }) => status === 'queued' || status === 'running')
      ? PROGRESS_POLL_MS
      : false,
});

/** Starts to write a file with the applications that match the filters. */
export const createExportMutation = mutationOptions({
  mutationFn: (input: CreateExportInput) =>
    request<ApplicationExport>('POST', '/api/exports', { body: input }),
  onSuccess: (_created, _input, _result, { client }) =>
    void client.invalidateQueries({ queryKey: EXPORTS_KEY }),
});

/** Where the browser downloads the finished file. */
export function exportFileAddress(id: number): string {
  return `/api/exports/${id}/file`;
}
