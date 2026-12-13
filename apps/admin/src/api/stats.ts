import { authFetch } from './auth'

/** `GET /admin/stats` (Contracts.Admin.AdminStats): totals over all readers, never one person's data. */
export interface AdminStats {
  accounts: { accounts: number; guests: number; new7Days: number; new30Days: number; activated30Days: number }
  reading: { readers7Days: number; readers30Days: number; minutes7Days: number }
  reach: { savedWords: number; highlights: number; sharedChapters: number; newFriends: number }
  retention: { week: string; accounts: number; readInWeek2: number }[]
  topWanted: { workKey: string; title: string | null; author: string | null; readers: number }[]
  recentSignups: { at: string; method: string; activated: boolean }[]
}

export const getStats = () => authFetch<AdminStats>('/admin/stats')
