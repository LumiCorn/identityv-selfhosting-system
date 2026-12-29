export type DeliveryStatus = 'pending' | 'sent';
export type ContactType = 'black' | 'white';

export interface Account {
  id: string;
  name: string;
  dailyLimit: number;
}

export interface DeliveryRecord {
  id: string;
  accountId: string;
  date: string;
  time: string;
  nickname: string;
  playerUid: string;
  item: string;
  echoes: number;
  status: DeliveryStatus;
  createdAt: number;
}

export interface Contact {
  id: string;
  name: string;
  playerUid: string;
  type: ContactType;
  createdAt: number;
}

export interface LedgerState {
  accounts: Account[];
  activeAccountId: string;
  records: DeliveryRecord[];
  contacts: Contact[];
}

export interface CreateDeliveryInput {
  accountId: string;
  date: string;
  time: string;
  nickname: string;
  playerUid: string;
  item: string;
  echoes: number;
}
