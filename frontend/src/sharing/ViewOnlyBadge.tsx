/** Tells someone who opened a view-only link why they can't edit. */
export function ViewOnlyBadge() {
  return (
    <span className="flex h-9 shrink-0 items-center rounded-md border border-border px-2 text-label font-bold text-ink">
      View only
    </span>
  )
}
