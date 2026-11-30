import type { ComponentProps } from 'react'

import { TabsList, TabsTrigger } from '@cherrystudio/ui'

export function ResourceCatalogTabsList(props: ComponentProps<typeof TabsList>) {
  return <TabsList className="mx-6 h-11 shrink-0 justify-start gap-6 rounded-none bg-transparent p-0" {...props} />
}

export function ResourceCatalogTab(props: ComponentProps<typeof TabsTrigger>) {
  return (
    <TabsTrigger
      className="h-10 flex-none rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-1.5 font-medium text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:border-foreground dark:data-[state=active]:bg-transparent"
      {...props}
    />
  )
}
