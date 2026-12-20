import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Modal } from './Modal'
import { ThemeSelect } from '../ThemeSelect'

describe('Modal', () => {
  it('does not render when open is false', () => {
    render(
      <Modal open={false} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )
    expect(screen.queryByText('Modal content')).not.toBeInTheDocument()
  })
  it('renders when open is true', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )
    expect(screen.getByText('Modal content')).toBeInTheDocument()
  })
  it('renders title when provided', () => {
    render(
      <Modal open={true} onClose={vi.fn()} title='Test Modal'>
        <div>Modal content</div>
      </Modal>
    )
    expect(screen.getByText('Test Modal')).toBeInTheDocument()
  })
  it('does not render title when not provided', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })
  it('calls onClose when backdrop is clicked', () => {
    const onClose = vi.fn()

    render(
      <Modal open={true} onClose={onClose}>
        <div>Modal content</div>
      </Modal>
    )
    const backdrop = screen.getByTestId('modal-backdrop')

    expect(backdrop).toBeInTheDocument()
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledOnce()
  })
  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn()

    render(
      <Modal open={true} onClose={onClose} title='Test Modal'>
        <div>Modal content</div>
      </Modal>
    )
    const closeButton = screen.getByRole('button', { name: 'Close' })

    fireEvent.click(closeButton)
    expect(onClose).toHaveBeenCalledOnce()
  })
  it('calls onClose when ESC key is pressed and prevents default native dismissal', () => {
    const onClose = vi.fn()

    render(
      <Modal open={true} onClose={onClose}>
        <div>Modal content</div>
      </Modal>
    )
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })

    document.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledOnce()
  })
  it('prevents native dialog cancel dismissal while onClose guards against closing and restores state cleanly on close and reopen', () => {
    let blockClose = true
    const onClose = vi.fn(() => {
      if (!blockClose) {
        isOpen = false
      }
    })
    let isOpen = true

    const { rerender } = render(
      <Modal open={isOpen} onClose={onClose}>
        <div>Pending modal content</div>
      </Modal>
    )
    const dialog = document.querySelector('dialog')

    expect(dialog).not.toBeNull()
    expect(dialog).toHaveAttribute('open')
    expect(document.body.style.overflow).toBe('hidden')

    const escEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })

    document.dispatchEvent(escEvent)
    expect(escEvent.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(dialog).toHaveAttribute('open')

    const cancelEvent = new Event('cancel', { bubbles: false, cancelable: true })

    dialog?.dispatchEvent(cancelEvent)
    expect(cancelEvent.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(dialog).toHaveAttribute('open')
    expect(screen.getByText('Pending modal content')).toBeInTheDocument()

    blockClose = false
    onClose()
    rerender(
      <Modal open={isOpen} onClose={onClose}>
        <div>Pending modal content</div>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('unset')
    expect(screen.queryByText('Pending modal content')).not.toBeInTheDocument()

    isOpen = true
    rerender(
      <Modal open={isOpen} onClose={onClose}>
        <div>Pending modal content</div>
      </Modal>
    )
    const reopenedDialog = document.querySelector('dialog')

    expect(reopenedDialog).toHaveAttribute('open')
    expect(document.body.style.overflow).toBe('hidden')
    expect(screen.getByText('Pending modal content')).toBeInTheDocument()
  })
  it('does not close on ESC that an inner layer already handled (defaultPrevented)', () => {
    const onClose = vi.fn()

    render(
      <Modal open={true} onClose={onClose}>
        <div>Modal content</div>
      </Modal>
    )
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })

    event.preventDefault()
    document.dispatchEvent(event)
    expect(onClose).not.toHaveBeenCalled()
  })
  it('closing an inner ThemeSelect with ESC does not close the whole modal', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(
      <Modal open={true} onClose={onClose}>
        <ThemeSelect
          value=''
          onChange={() => {}}
          placeholder='Pick'
          options={[{ value: 'a', label: 'Alpha' }] as const}
        />
      </Modal>
    )
    await user.click(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: 'Alpha' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('option', { name: 'Alpha' })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
  it('does not close on ESC when modal is closed', () => {
    const onClose = vi.fn()

    render(
      <Modal open={false} onClose={onClose}>
        <div>Modal content</div>
      </Modal>
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })
  it('does not call onClose when modal content is clicked', () => {
    const onClose = vi.fn()

    render(
      <Modal open={true} onClose={onClose}>
        <div>Modal content</div>
      </Modal>
    )
    const content = screen.getByText('Modal content')

    fireEvent.click(content)
    expect(onClose).not.toHaveBeenCalled()
  })
  it.each([
    ['applies correct size class for sm size', 'sm', '.max-w-md'],
    ['applies correct size class for md size (default)', undefined, '.max-w-lg'],
    ['applies correct size class for lg size', 'lg', '.max-w-2xl'],
    ['applies correct size class for xl size', 'xl', '.max-w-4xl'],
  ] satisfies [string, 'sm' | 'md' | 'lg' | 'xl' | undefined, string][])(
    '%s',
    (_name, size, expectedClass) => {
      const sizeProps = size === undefined ? {} : { size }

      render(
        <Modal open={true} onClose={vi.fn()} {...sizeProps}>
          <div>Modal content</div>
        </Modal>
      )
      const modal = document.querySelector(expectedClass)

      expect(modal).toBeInTheDocument()
    }
  )
  it('sets body overflow to hidden when open', () => {
    document.body.style.overflow = ''
    const { rerender } = render(
      <Modal open={false} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )

    expect(document.body.style.overflow).toBe('')
    rerender(
      <Modal open={true} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('hidden')
  })
  it('restores body overflow when closed', () => {
    const { rerender } = render(
      <Modal open={true} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )

    expect(document.body.style.overflow).toBe('hidden')
    rerender(
      <Modal open={false} onClose={vi.fn()}>
        <div>Modal content</div>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('unset')
  })
  it('moves focus to first focusable child on open', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <button type='button'>First</button>
        <button type='button'>Second</button>
      </Modal>
    )
    const first = screen.getByRole('button', { name: 'First' })

    expect(document.activeElement).toBe(first)
  })
  it('restores focus to the trigger element when modal closes', () => {
    const trigger = document.createElement('button')

    trigger.textContent = 'Trigger'
    document.body.appendChild(trigger)
    trigger.focus()
    expect(document.activeElement).toBe(trigger)
    const { rerender } = render(
      <Modal open={true} onClose={vi.fn()}>
        <button type='button'>Inside</button>
      </Modal>
    )

    expect(document.activeElement).not.toBe(trigger)
    rerender(
      <Modal open={false} onClose={vi.fn()}>
        <button type='button'>Inside</button>
      </Modal>
    )
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })
  it('wraps focus from last focusable to first on Tab', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <button type='button'>First</button>
        <button type='button'>Last</button>
      </Modal>
    )
    const first = screen.getByRole('button', { name: 'First' })
    const last = screen.getByRole('button', { name: 'Last' })

    last.focus()
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
  })
  it('wraps focus from first focusable to last on Shift+Tab', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <button type='button'>First</button>
        <button type='button'>Last</button>
      </Modal>
    )
    const first = screen.getByRole('button', { name: 'First' })
    const last = screen.getByRole('button', { name: 'Last' })

    first.focus()
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })
  it('lets Tab pass through when active element is in the middle of focusable set', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <button type='button'>First</button>
        <button type='button'>Middle</button>
        <button type='button'>Last</button>
      </Modal>
    )
    const middle = screen.getByRole('button', { name: 'Middle' })

    middle.focus()
    expect(document.activeElement).toBe(middle)
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })

    fireEvent(middle, event)
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(middle)
  })
  it('blocks Tab when modal has no focusable content', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <div>No interactive content</div>
      </Modal>
    )
    const dialog = document.querySelector('dialog')

    expect(dialog).toBeInTheDocument()
    if (dialog === null) return
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })

    fireEvent(dialog, event)
    expect(event.defaultPrevented).toBe(true)
  })
  it('does not interfere with non-Tab keys', () => {
    render(
      <Modal open={true} onClose={vi.fn()}>
        <button type='button'>Inside</button>
      </Modal>
    )
    const inside = screen.getByRole('button', { name: 'Inside' })

    inside.focus()
    fireEvent.keyDown(inside, { key: 'Enter' })
    expect(document.activeElement).toBe(inside)
  })
  it('portals a ThemeSelect dropdown into the top-layer dialog so it opens above the modal', async () => {
    const user = userEvent.setup()

    render(
      <Modal open={true} onClose={vi.fn()}>
        <ThemeSelect
          value=''
          onChange={() => {}}
          placeholder='Pick'
          options={[{ value: 'a', label: 'Alpha' }] as const}
        />
      </Modal>
    )
    await user.click(screen.getByRole('combobox'))
    const dialog = document.querySelector('dialog')
    const option = screen.getByRole('option', { name: 'Alpha' })

    expect(dialog).not.toBeNull()
    expect(dialog?.contains(option)).toBe(true)
  })
})
