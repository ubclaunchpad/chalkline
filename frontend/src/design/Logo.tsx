import type { CSSProperties, HTMLAttributes } from 'react'
import wordmark from '../assets/logos/chalkline-wordmark.svg'

type LogoProps = Omit<HTMLAttributes<HTMLSpanElement>, 'children' | 'role'> & {
  decorative?: boolean
  label?: string
}

/** Width and height of the Figma wordmark. */
const ASPECT_RATIO = '619 / 109'

/**
 * The approved Figma wordmark, exported as outlined SVG paths. The SVG is used
 * as a mask over the `logo` colour token so the wordmark follows the theme:
 * the approved blue-light in dark, ink in light. Size it with a width class;
 * the height follows the wordmark's proportions.
 */
export function Logo({
  decorative = false,
  label = 'Chalkline',
  className = '',
  style,
  ...props
}: LogoProps) {
  const mask = `url("${wordmark}") center / contain no-repeat`
  const logoStyle: CSSProperties = {
    aspectRatio: ASPECT_RATIO,
    mask,
    WebkitMask: mask,
    ...style,
  }
  return (
    <span
      {...props}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': label })}
      data-logo
      className={`inline-block bg-logo ${className}`.trimEnd()}
      style={logoStyle}
    />
  )
}
