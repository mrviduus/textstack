import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BookDescription } from '../BookDescription'

vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k.split('.').pop() }) }))

afterEach(() => { cleanup(); vi.restoreAllMocks() })

/** jsdom has no layout: the text's full height, against the 40 px that show. */
const fullHeight = (px: number) => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(px)
}
const show = () => render(<BookDescription text="A year by a pond." canEdit={false} onSave={async () => null} />)

it('a long description opens and closes', () => {
  fullHeight(200)
  show()
  const words = screen.getByText('A year by a pond.')
  expect(words.className).toContain('--closed')
  fireEvent.click(screen.getByRole('button', { name: 'more' }))
  expect(words.className).not.toContain('--closed')
  fireEvent.click(screen.getByRole('button', { name: 'less' }))
  expect(words.className).toContain('--closed')
})

it('a short description has no button', () => {
  fullHeight(40)
  show()
  expect(screen.queryByRole('button')).toBeNull()
})
