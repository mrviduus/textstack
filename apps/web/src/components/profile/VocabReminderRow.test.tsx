import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const reminder = vi.hoisted(() => ({
  settings: { enabled: false, hour: 19, minute: 0 },
  set: vi.fn(),
  present: true,
}))
vi.mock('../../platform', () => ({
  platform: { get vocabReminder() { return reminder.present ? { get: () => reminder.settings, set: reminder.set } : undefined } },
}))

import { VocabReminderRow } from './VocabReminderRow'

describe('the reminder row of the Profile page', () => {
  beforeEach(() => {
    reminder.settings = { enabled: false, hour: 19, minute: 0 }
    reminder.set.mockReset()
    reminder.present = true
  })

  it('is not shown where the platform has no reminders (the website)', () => {
    reminder.present = false
    const { container } = render(<VocabReminderRow />)
    expect(container).toBeEmptyDOMElement()
  })

  it('turned on, shows its time and the three times of day; another time is set at once', async () => {
    reminder.set.mockResolvedValue(true)
    render(<VocabReminderRow />)
    fireEvent.click(screen.getByRole('switch', { name: /daily review reminder/i }))
    expect(await screen.findByText('19:00')).toBeInTheDocument()
    expect(reminder.set).toHaveBeenCalledWith({ enabled: true, hour: 19, minute: 0 }, expect.objectContaining({ title: 'Time to review' }))
    fireEvent.click(screen.getByRole('button', { name: 'Morning' }))
    expect(await screen.findByText('08:00')).toBeInTheDocument()
  })

  it('stays off and says why when the reader refuses notifications', async () => {
    reminder.set.mockResolvedValue(false)
    render(<VocabReminderRow />)
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/enable notifications/i)
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
  })
})
