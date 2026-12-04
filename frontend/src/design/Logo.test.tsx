// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Logo } from './Logo'

afterEach(cleanup)

describe('Logo', () => {
  it('renders the approved wordmark with an accessible name and proportions', () => {
    render(<Logo />)

    const logo = screen.getByRole('img', { name: 'Chalkline' })
    expect(logo.style.aspectRatio).toBe('619 / 109')
    expect(logo.style.mask).toContain('chalkline-wordmark.svg')
  })

  it('draws in the logo colour token so it follows the theme', () => {
    render(<Logo />)

    expect(screen.getByRole('img', { name: 'Chalkline' }).className).toContain(
      'bg-logo',
    )
  })

  it('keeps sizing classes from the caller', () => {
    render(<Logo className="w-28" />)

    expect(screen.getByRole('img', { name: 'Chalkline' }).className).toContain(
      'w-28',
    )
  })

  it('can be marked decorative', () => {
    render(<Logo decorative data-testid="logo" />)

    const logo = screen.getByTestId('logo')
    expect(logo.getAttribute('aria-hidden')).toBe('true')
    expect(logo.getAttribute('role')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
  })
})
