import { Blocks, Plug } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cherrystudio/ui'
import {
  // OrgSkillCatalogView,
  OrgSkillCatalogView,
  RecommendedSkillCatalogView,
  SkillCatalogDialogs,
  SkillCatalogHeaderActions,
  SkillCatalogView
} from '@renderer/components/resourceCatalog/catalog'
import { ResourceCatalogSearchInput } from '@renderer/components/resourceCatalog/ResourceCatalogSearchInput'
import { ResourceCatalogTab, ResourceCatalogTabsList } from '@renderer/components/resourceCatalog/ResourceCatalogTabs'
import { useResourceCatalogController } from '@renderer/hooks/resourceCatalog'
// import { useOrgAccountSession } from '@renderer/hooks/useOrgAccountSession'
import { useOrgAccountSession } from '@renderer/hooks/useOrgAccountSession'

interface SkillsConnectorsPageProps {
  connectorView: (search: string) => ReactNode
  connectorActions?: ReactNode
}

const discoveryTabClassName =
  'h-8 rounded-md px-2.5 py-0 text-xs after:hidden hover:bg-muted data-[state=active]:bg-muted'

export default function SkillsConnectorsPage({ connectorView, connectorActions }: SkillsConnectorsPageProps) {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState('skill')
  const [skillView, setSkillView] = useState('discover')
  const { status: accountStatus } = useOrgAccountSession()
  // MEA:enterprise-java-resources 仅恢复Java公共目录，不恢复其他市场。
  const showPublicCatalog = accountStatus?.phase === 'signed-in' && accountStatus.authMode === 'management-java'
  const skillController = useResourceCatalogController('skill', { clientSideSkillSearch: true })

  const { search, onSearchChange } = skillController.gridProps

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="flex h-full min-h-0 flex-col gap-0">
      <header className="mt-4 flex h-(--navbar-height) shrink-0 items-center justify-between gap-4 px-6">
        <TabsList className="h-9 shrink-0 gap-1 bg-transparent p-0">
          <TabsTrigger
            value="skill"
            className="h-8 flex-none gap-2 border-0 px-2.5 py-1.5 text-muted-foreground shadow-none hover:bg-muted/60 hover:text-foreground data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-foreground dark:data-[state=active]:text-background">
            <Blocks className="size-3.5" />
            {t('settings.skills.title')}
          </TabsTrigger>
          <TabsTrigger
            value="connector"
            className="h-8 flex-none gap-2 border-0 px-2.5 py-1.5 text-muted-foreground shadow-none hover:bg-muted/60 hover:text-foreground data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-foreground dark:data-[state=active]:text-background">
            <Plug className="size-3.5" />
            {t('workspace.resources.connectors')}
          </TabsTrigger>
        </TabsList>

        <div className="flex min-w-0 items-center gap-2">
          <ResourceCatalogSearchInput
            value={search}
            onValueChange={onSearchChange}
            placeholder={t('library.toolbar.search_placeholder')}
            className="w-64 max-w-[32vw] max-lg:w-40"
          />
          {activeTab === 'skill' ? (
            <SkillCatalogHeaderActions controller={skillController} showSearch={false} />
          ) : (
            connectorActions
          )}
        </div>
      </header>

      <TabsContent value="skill" className="flex min-h-0 flex-1 flex-col">
        <Tabs value={skillView} onValueChange={setSkillView} className="min-h-0 flex-1 gap-0">
          <ResourceCatalogTabsList>
            <ResourceCatalogTab value="discover">{t('settings.mcp.discover')}</ResourceCatalogTab>
            <ResourceCatalogTab value="installed">{t('workspace.skillsConnectors.mySkills')}</ResourceCatalogTab>
          </ResourceCatalogTabsList>
          <TabsContent value="discover" className="flex min-h-0 flex-1 flex-col pt-3">
            <Tabs
              key={String(showPublicCatalog)}
              defaultValue="recommended"
              variant="underline"
              className="min-h-0 flex-1 gap-0">
              <TabsList aria-label={t('settings.mcp.discover')} className="mx-6 shrink-0 gap-1">
                <TabsTrigger value="recommended" className={discoveryTabClassName}>
                  {t('workspace.skill_catalog.recommended')}
                </TabsTrigger>
                {showPublicCatalog && (
                  <TabsTrigger value="org" className={discoveryTabClassName}>
                    {t('settings.mcp.publicConnectors')}
                  </TabsTrigger>
                )}
              </TabsList>
              <TabsContent value="recommended" className="min-h-0">
                <RecommendedSkillCatalogView search={search} onViewInstalled={() => setSkillView('installed')} />
              </TabsContent>
              {showPublicCatalog && (
                <TabsContent value="org" className="min-h-0">
                  <OrgSkillCatalogView search={search} />
                </TabsContent>
              )}
            </Tabs>
          </TabsContent>
          <TabsContent value="installed" className="flex min-h-0 flex-1 flex-col">
            <SkillCatalogView controller={skillController} secondary showDialogs={false} />
          </TabsContent>
        </Tabs>
      </TabsContent>
      <TabsContent value="connector" className="min-h-0 flex-1">
        {connectorView(search)}
      </TabsContent>
      <SkillCatalogDialogs controller={skillController} />
    </Tabs>
  )
}
