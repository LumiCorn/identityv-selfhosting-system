import type { Account, Contact, DeliveryRecord, CreateDeliveryInput, LedgerState } from '@identityv/shared';

const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
const TOKEN_KEY = 'identityv-ledger-access-token';

export const apiBaseUrl = configuredBaseUrl;
export const isApiConfigured = Boolean(configuredBaseUrl);
export const getApiToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setApiToken = (token: string) => localStorage.setItem(TOKEN_KEY, token.trim());
export const clearApiToken = () => localStorage.removeItem(TOKEN_KEY);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!apiBaseUrl) throw new Error('未配置 VITE_API_BASE_URL');
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(getApiToken() ? { 'X-Ledger-Token': getApiToken() } : {}),
      ...(init?.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(payload.error || `API 请求失败：${response.status}`) as Error & { status?: number };
    failure.status = response.status;
    throw failure;
  }
  return payload as T;
}

export const api = {
  listAccounts: () => request<Account[]>('/api/accounts'),
  createAccount: (input: Pick<Account, 'name' | 'dailyLimit'>) => request<Account>('/api/accounts', { method: 'POST', body: JSON.stringify(input) }),
  deleteAccount: (id: string) => request<{ ok: true }>(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listRecords: (accountId: string, date: string) => request<DeliveryRecord[]>(`/api/records?accountId=${encodeURIComponent(accountId)}&date=${encodeURIComponent(date)}`),
  createRecord: (input: CreateDeliveryInput) => request<DeliveryRecord>('/api/records', { method: 'POST', body: JSON.stringify(input) }),
  updateRecord: (id: string, input: Partial<Pick<DeliveryRecord, 'time' | 'nickname' | 'playerUid' | 'item' | 'echoes' | 'status'>>) => request<{ ok: true }>(`/api/records/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteRecord: (id: string) => request<{ ok: true }>(`/api/records/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listContacts: () => request<Contact[]>('/api/contacts'),
  createContact: (input: Pick<Contact, 'name' | 'playerUid' | 'type'>) => request<Contact>('/api/contacts', { method: 'POST', body: JSON.stringify(input) }),
  deleteContact: (id: string) => request<{ ok: true }>(`/api/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  replaceSnapshot: (snapshot: Pick<LedgerState, 'accounts' | 'records' | 'contacts'>) => request<{ ok: true; accounts: number; records: number; contacts: number }>('/api/snapshot', { method: 'PUT', body: JSON.stringify(snapshot) }),
};
