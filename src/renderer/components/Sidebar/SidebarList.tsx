import type { ReactNode } from 'react'

import { MenuItem, Tooltip } from '@cherrystudio/ui'
import { CommandContextMenu } from '@renderer/components/command'
import { cn } from '@renderer/utils/style'

import { ActiveIndicator } from './primitives'
import type { SidebarClickGuard } from './SidebarSortableList'
import { SidebarSortableList } from './SidebarSortableList'
import { SidebarTooltip } from './Tooltip'
import type { ResolvedSidebarEntry, SidebarActiveState, SidebarVisibleLayout } from './types'

export interface SidebarListProps {
  layout: SidebarVisibleLayout
  entries: ResolvedSidebarEntry[]
  active: SidebarActiveState
  onReorder?: (event: { oldIndex: number; newIndex: number }) => void
  onContextMenuOpenChange?: (open: boolean) => void
}

/**
 * Renders built-in apps and mini apps as one continuous, drag-reorderable list.
 * A single `SidebarSortableList` (one dnd-kit context) backs the whole list, so a
 * drag can move an item to any position regardless of type — apps and mini apps
 * freely interleave with no divider between them.
 *
 * Entries are already resolved to a type-agnostic shape (see
 * `components/app/sidebarVariants`), so this presentation layer never switches on
 * whether a row is an app or a mini app.
 */
export function SidebarList({ layout, ...props }: SidebarListProps) {
  if (layout === 'icon') return <IconList {...props} />
  return <FullList {...props} />
}

type ListProps = Omit<SidebarListProps, 'layout'>

export function SidebarEntryList({
  entries,
  active,
  layout,
  onContextMenuOpenChange
}: Pick<SidebarListProps, 'entries' | 'active' | 'layout' | 'onContextMenuOpenChange'>) {
  if (layout === 'icon') {
    return <IconList entries={entries} active={active} onContextMenuOpenChange={onContextMenuOpenChange} />
  }

  return <FullList entries={entries} active={active} onContextMenuOpenChange={onContextMenuOpenChange} />
}

function EntryContextMenu({
  children,
  items,
  onOpenChange
}: {
  children: ReactNode
  items?: ResolvedSidebarEntry['contextMenuItems']
  onOpenChange?: (open: boolean) => void
}) {
  if (!items?.length) return <>{children}</>

  return (
    <CommandContextMenu location="webcontents.context" extraItems={items} onOpenChange={onOpenChange}>
      {children}
    </CommandContextMenu>
  )
}

function createAuxClickHandler(entry: ResolvedSidebarEntry, guardClick: SidebarClickGuard) {
  if (entry.disabled || !entry.onOpenNewTab) return undefined
  return guardClick(entry.key, (e: React.MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault()
      entry.onOpenNewTab?.()
    }
  })
}

function preventMiddleClickAutoscroll(e: React.MouseEvent) {
  if (e.button === 1) e.preventDefault()
}

function IconList({ entries, active, onReorder, onContextMenuOpenChange }: ListProps) {
  return (
    <SidebarSortableList
      items={entries}
      itemKey="key"
      onReorder={onReorder}
      className="flex flex-col items-center gap-0.5 px-1.5 [-webkit-app-region:no-drag]">
      {(entry, guardClick) => {
        const isActive = !entry.disabled && entry.isActive(active)

        return (
          <SidebarTooltip key={entry.key} content={entry.label}>
            <EntryContextMenu items={entry.contextMenuItems} onOpenChange={onContextMenuOpenChange}>
              <button
                type="button"
                aria-label={entry.label}
                aria-current={isActive ? 'page' : undefined}
                aria-disabled={entry.disabled || undefined}
                aria-description={entry.statusLabel}
                data-dnd-row-control
                onClick={entry.disabled ? undefined : guardClick(entry.key, entry.onOpen)}
                onMouseDown={preventMiddleClickAutoscroll}
                onAuxClick={createAuxClickHandler(entry, guardClick)}
                className={`relative flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 ${
                  isActive
                    ? 'bg-[var(--sidebar-active-bg)] text-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                }`}>
                {isActive && <ActiveIndicator className="rounded-full" />}
                {entry.renderIcon(18, 'lg')}
              </button>
            </EntryContextMenu>
          </SidebarTooltip>
        )
      }}
    </SidebarSortableList>
  )
}

function FullList({ entries, active, onReorder, onContextMenuOpenChange }: ListProps) {
  return (
    <SidebarSortableList
      items={entries}
      itemKey="key"
      onReorder={onReorder}
      className="space-y-0.5 px-2 [-webkit-app-region:no-drag]">
      {(entry, guardClick: SidebarClickGuard) => {
        const isActive = !entry.disabled && entry.isActive(active)

        return (
          <div key={entry.key} className="relative">
            <Tooltip
              content={entry.statusLabel ? `${entry.label} — ${entry.statusLabel}` : entry.label}
              placement="right"
              delay={400}
              fullWidthTrigger>
              <EntryContextMenu items={entry.contextMenuItems} onOpenChange={onContextMenuOpenChange}>
                <MenuItem
                  variant="ghost"
                  icon={entry.presentation === 'history' ? undefined : entry.renderIcon(16, 'md')}
                  label={entry.label}
                  active={isActive}
                  aria-current={isActive ? 'page' : undefined}
                  aria-disabled={entry.disabled || undefined}
                  aria-description={entry.statusLabel}
                  data-dnd-row-control
                  onClick={entry.disabled ? undefined : guardClick(entry.key, entry.onOpen)}
                  onMouseDown={preventMiddleClickAutoscroll}
                  onAuxClick={createAuxClickHandler(entry, guardClick)}
                  className={cn(
                    'rounded-lg',
                    entry.presentation === 'primary' &&
                      'bg-foreground font-medium text-background hover:bg-foreground/90 hover:text-background data-[active=true]:bg-foreground data-[active=true]:text-background',
                    entry.presentation === 'history' &&
                      'min-h-7.5 pl-6 text-[12px] text-muted-foreground hover:text-foreground data-[active=true]:bg-resource-list-row-selected data-[active=true]:text-resource-list-row-selected-foreground data-[active=true]:font-medium',
                    (!entry.presentation || entry.presentation === 'default') &&
                      '[&>span:first-child]:text-muted-foreground data-[active=true]:bg-resource-list-row-selected data-[active=true]:text-resource-list-row-selected-foreground data-[active=true]:font-medium data-[active=true]:[&>span:first-child]:text-resource-list-row-selected-foreground'
                  )}
                />
              </EntryContextMenu>
            </Tooltip>
          </div>
        )
      }}
    </SidebarSortableList>
  )
}
