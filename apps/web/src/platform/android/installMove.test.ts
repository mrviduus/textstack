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
  shell.moveExpoDatabase.mockResolvedValue({ moved: false })
})

it('installMove_FirstLaunchOverTheExpoApp_TheSettingsAreHereBeforeTheDatabaseMoves', async () => {
  shell.expoStoredKeys.mockResolvedValue({
    values: { textstack_v2_wipe_pending: '1', textstack_v2_owner_email: 'reader@example.test', textstack_native_language: 'de' },
  })
  shell.moveExpoDatabase.mockImplementation(async () => {
    // The safety key (#1608) is stored before any book can be listed.
    expect(localStorage.getItem('textstack_v2_wipe_pending')).toBe('1')
    return { moved: true, counts: { books: 1 } }
  })

  await (await load())()

  expect(localStorage.getItem('textstack_v2_owner_email')).toBe('reader@example.test')
  expect(localStorage.getItem('textstack_native_language')).toBe('de')
  expect(shell.moveExpoDatabase).toHaveBeenCalledOnce()
})

it('installMove_NextLaunch_TheSettingsAreNotReadAgain', async () => {
  shell.expoStoredKeys.mockResolvedValue({ values: { textstack_native_language: 'de' } })
  await (await load())()
  localStorage.setItem('textstack_native_language', 'fr')   // the reader's choice in this app

  await (await load())()

  expect(shell.expoStoredKeys).toHaveBeenCalledOnce()
  expect(localStorage.getItem('textstack_native_language')).toBe('fr')
})

it('installMove_ReminderWasOnInTheExpoApp_TheTimeIsKeptAndTheReminderIsOff', async () => {
  shell.expoStoredKeys.mockResolvedValue({ values: { 'vocab.reminder.settings': '{"enabled":true,"hour":8,"minute":30}' } })

  await (await load())()

  expect(JSON.parse(localStorage.getItem('vocab.reminder.settings')!)).toEqual({ enabled: false, hour: 8, minute: 30 })
})

it('installMove_TheDatabaseMoveFails_RejectsReportsOnceAndTheNextCallTriesAgain', async () => {
  shell.moveExpoDatabase.mockRejectedValueOnce(new Error('the copy differs from the source'))
  const installMove = await load()

  await expect(installMove()).rejects.toThrow('the copy differs')
  expect(reportError).toHaveBeenCalledOnce()

  await installMove()
  expect(shell.moveExpoDatabase).toHaveBeenCalledTimes(2)
})

it('installMove_TheSettingsCannotBeRead_TheDatabaseStillMovesAndTheNextLaunchReadsThemAgain', async () => {
  shell.expoStoredKeys.mockRejectedValueOnce(new Error('unreadable'))

  await (await load())()
  expect(shell.moveExpoDatabase).toHaveBeenCalledOnce()
  expect(reportError).toHaveBeenCalledOnce()

  await (await load())()
  expect(shell.expoStoredKeys).toHaveBeenCalledTimes(2)
})
