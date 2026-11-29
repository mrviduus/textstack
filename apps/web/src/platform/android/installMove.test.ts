import { beforeEach, expect, it, vi } from 'vitest'

const shell = vi.hoisted(() => ({ expoStoredKeys: vi.fn(), moveExpoDatabase: vi.fn() }))
vi.mock('./shell', () => ({ Shell: shell }))
const reportError = vi.hoisted(() => vi.fn())
vi.mock('../../lib/sentry', () => ({ reportError }))

/** A new module per test: the move runs once per process. */
const load = async () => {
  vi.resetModules()
  return (await import('./installMove')).installMove
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  shell.expoStoredKeys.mockResolvedValue({ values: {} })
  shell.moveExpoDatabase.mockResolvedValue({ moved: false, fromExpo: false })
})

it('installMove_FirstLaunchOverTheExpoApp_TheDatabaseAndTheSettingsAreHere', async () => {
  shell.moveExpoDatabase.mockResolvedValue({ moved: true, fromExpo: true, counts: { books: 1 } })
  shell.expoStoredKeys.mockResolvedValue({
    values: { textstack_v2_wipe_pending: '1', textstack_v2_owner_email: 'reader@example.test', textstack_native_language: 'de' },
  })
  localStorage.setItem('textstack_native_language', 'en')   // a default stored by a render that did not wait

  await (await load())()

  expect(localStorage.getItem('textstack_v2_wipe_pending')).toBe('1')   // the safety key (#1608)
  expect(localStorage.getItem('textstack_v2_owner_email')).toBe('reader@example.test')
  expect(localStorage.getItem('textstack_native_language')).toBe('de')
})

it('installMove_NextLaunch_TheSettingsAreNotReadAgain', async () => {
  shell.moveExpoDatabase.mockResolvedValueOnce({ moved: true, fromExpo: true }).mockResolvedValue({ moved: false, fromExpo: true })
  shell.expoStoredKeys.mockResolvedValue({ values: { textstack_native_language: 'de' } })
  await (await load())()
  localStorage.setItem('textstack_native_language', 'fr')   // the reader's choice in this app

  await (await load())()

  expect(shell.expoStoredKeys).toHaveBeenCalledOnce()
  expect(localStorage.getItem('textstack_native_language')).toBe('fr')
})

it('installMove_TheDatabaseIsThisAppsOwn_NoSettingOfTheExpoAppIsRead', async () => {
  shell.moveExpoDatabase.mockResolvedValue({ moved: false, fromExpo: false })

  await (await load())()

  expect(shell.expoStoredKeys).not.toHaveBeenCalled()
})

it('installMove_ReminderWasOnInTheExpoApp_TheTimeIsKeptAndTheReminderIsOff', async () => {
  shell.moveExpoDatabase.mockResolvedValue({ moved: true, fromExpo: true })
  shell.expoStoredKeys.mockResolvedValue({ values: { 'vocab.reminder.settings': '{"enabled":true,"hour":8,"minute":30}' } })

  await (await load())()

  expect(JSON.parse(localStorage.getItem('vocab.reminder.settings')!)).toEqual({ enabled: false, hour: 8, minute: 30 })
})

it('installMove_TheDatabaseMoveFails_RejectsAndReportsOnceInThisLaunchAndTheNextLaunchTriesAgain', async () => {
  shell.moveExpoDatabase.mockRejectedValueOnce(new Error('the copy differs from the source'))
  const installMove = await load()

  await expect(installMove()).rejects.toThrow('the copy differs')
  await expect(installMove()).rejects.toThrow('the copy differs')
  expect(shell.moveExpoDatabase).toHaveBeenCalledOnce()
  expect(reportError).toHaveBeenCalledOnce()

  shell.moveExpoDatabase.mockResolvedValue({ moved: true, fromExpo: true })
  await (await load())()
  expect(shell.moveExpoDatabase).toHaveBeenCalledTimes(2)
})

it('installMove_TheSettingsCannotBeRead_TheMoveFailsAndTheNextLaunchReadsThemAgain', async () => {
  shell.moveExpoDatabase.mockResolvedValueOnce({ moved: true, fromExpo: true }).mockResolvedValue({ moved: false, fromExpo: true })
  shell.expoStoredKeys.mockRejectedValueOnce(new Error('unreadable'))

  // The database is not opened without the safety key: `sqliteDb.ts` waits for this promise.
  await expect((await load())()).rejects.toThrow('unreadable')

  shell.expoStoredKeys.mockResolvedValue({ values: { textstack_v2_wipe_pending: '1' } })
  await (await load())()
  expect(localStorage.getItem('textstack_v2_wipe_pending')).toBe('1')
})

it('installMove_TheExpoDatabaseIsDamaged_MovedAsItIsAndReported', async () => {
  shell.moveExpoDatabase.mockResolvedValue({ moved: true, fromExpo: true, damaged: 'row 3 missing from index' })

  await (await load())()

  expect(reportError).toHaveBeenCalledOnce()
})
