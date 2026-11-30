import { FolderCog } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Dialog,
  DialogContent,
  DialogTitle,
  Scrollbar,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '@cherrystudio/ui'
import { ResourceCatalogTab, ResourceCatalogTabsList } from '@renderer/components/resourceCatalog/ResourceCatalogTabs'
import { useMcpServers } from '@renderer/hooks/useMcpServer'
import { useOrgAccountSession } from '@renderer/hooks/useOrgAccountSession'
import { cn } from '@renderer/utils/style'

import BuiltinMcpServerList from './BuiltinMcpServerList'
import ExternalKnowledgeConnectorList from './ExternalKnowledgeConnectorList'
import McpMarketList from './McpMarketList'
import McpProviderSettings from './McpProviderSettings'
import McpServersList from './McpServersList'
// [enterprise] T0 组织连接器目录
import OrgConnectorList from './OrgConnectorList'
import { getMcpProviderLogo, getProviderDisplayName, type ProviderConfig, providers } from './providers/config'

type CatalogTab = 'discover' | 'providers' | 'mine'

const catalogPanelClassName = 'min-h-0 flex-1 pt-3'
const publicSubtabClassName =
  'h-8 rounded-md px-2.5 py-0 text-xs after:hidden hover:bg-muted data-[state=active]:bg-muted'

// MEA：连接器展示发现和我的 MCP；改为 true 可恢复扩展目录原实现。
const showExtendedCatalog = false

export default function McpCatalog({ search = '' }: { search?: string }) {
  const { t } = useTranslation()
  const { mcpServers } = useMcpServers()
  const { status: accountStatus } = useOrgAccountSession()
  // 原条件仅检查部署模式，未登录也会显示组织目录并触发 401。
  const showPublicCatalog =
    accountStatus?.phase === 'signed-in' &&
    // (accountStatus.authMode === 'management-exchange' || accountStatus.authMode === 'management-oauth')
    accountStatus.authMode === 'management-java'
  const [activeTab, setActiveTab] = useState<CatalogTab>('discover')
  const [externalVisit, setExternalVisit] = useState(0)
  const [selectedProvider, setSelectedProvider] = useState<ProviderConfig | null>(null)

  const changeTab = (value: string) => {
    setActiveTab(value as CatalogTab)
    if (value !== 'providers') setSelectedProvider(null)
  }

  return (
    <Tabs value={activeTab} onValueChange={changeTab} className="flex h-full min-h-0 flex-col gap-0">
      <ResourceCatalogTabsList>
        <ResourceCatalogTab value="discover">{t('settings.mcp.discover')}</ResourceCatalogTab>
        {/* <ResourceCatalogTab value="providers">{t('settings.mcp.providers')}</ResourceCatalogTab> */}
        <ResourceCatalogTab value="mine">{t('settings.mcp.myServers')}</ResourceCatalogTab>
      </ResourceCatalogTabsList>

      <TabsContent value="discover" className={cn(catalogPanelClassName, 'flex flex-col')}>
        <Tabs
          key={String(showPublicCatalog)}
          defaultValue="builtin"
          variant="underline"
          activationMode="manual"
          className="min-h-0 flex-1 gap-0">
          <TabsList aria-label={t('settings.mcp.discover')} className="mx-6 shrink-0 gap-1">
            <TabsTrigger value="builtin" className={publicSubtabClassName}>
              {t('settings.mcp.systemBuiltin', { defaultValue: t('settings.mcp.builtinServers') })}
            </TabsTrigger>
            {showPublicCatalog && (
              <>
                <TabsTrigger value="connectors" className={publicSubtabClassName}>
                  {t('settings.mcp.publicConnectors')}
                </TabsTrigger>
                {/* MEA:external-knowledge-connectors 显式激活才查询，重复点击重新查询。 */}
                <TabsTrigger
                  value="external"
                  className={publicSubtabClassName}
                  onMouseDown={(event) => {
                    if (event.button === 0 && !event.ctrlKey) setExternalVisit((value) => value + 1)
                  }}>
                  {t('settings.mcp.externalKnowledge.title')}
                </TabsTrigger>
              </>
            )}
            {showExtendedCatalog && (
              <TabsTrigger value="marketplace" className={publicSubtabClassName}>
                {t('settings.mcp.marketplaces')}
              </TabsTrigger>
            )}
          </TabsList>
          <TabsContent value="builtin" className="min-h-0">
            <Scrollbar className="@container/mcp-discover h-full px-6 py-5">
              <BuiltinMcpServerList variant="catalog" />
            </Scrollbar>
          </TabsContent>
          {showPublicCatalog && (
            <>
              <TabsContent value="connectors" className="min-h-0">
                <Scrollbar className="@container/mcp-discover h-full px-6 py-5">
                  <OrgConnectorList variant="catalog" search={search} />
                </Scrollbar>
              </TabsContent>
              <TabsContent value="external" className="min-h-0">
                <Scrollbar className="@container/mcp-discover h-full px-6 py-5">
                  <ExternalKnowledgeConnectorList visit={externalVisit} search={search} />
                </Scrollbar>
              </TabsContent>
            </>
          )}
          {showExtendedCatalog && (
            <TabsContent value="marketplace" className="min-h-0">
              <Scrollbar className="@container/mcp-discover h-full px-6 py-5">
                <McpMarketList variant="catalog" />
              </Scrollbar>
            </TabsContent>
          )}
        </Tabs>
      </TabsContent>

      {/* MEA：停用服务商目录内容，保留原实现以便恢复。 */}
      {showExtendedCatalog && (
        <TabsContent value="providers" className="min-h-0 flex-1">
          <Scrollbar className="@container/mcp-providers h-full px-6 py-5">
            <div className="grid @[1120px]/mcp-providers:grid-cols-4 @[560px]/mcp-providers:grid-cols-2 @[840px]/mcp-providers:grid-cols-3 grid-cols-1 gap-3">
              {providers.map((provider) => {
                const Logo = getMcpProviderLogo(provider.key)
                const providerName = getProviderDisplayName(provider, t)

                return (
                  <button
                    key={provider.key}
                    type="button"
                    className={cn(
                      'group flex min-h-20 items-center gap-3 rounded-lg border border-border-subtle bg-card p-3 text-left',
                      'transition-[background-color,border-color,box-shadow] hover:border-border-strong hover:bg-background-subtle hover:shadow-sm',
                      'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'
                    )}
                    onClick={() => setSelectedProvider(provider)}>
                    <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
                      {Logo ? (
                        <Logo.Avatar size={22} shape="circle" />
                      ) : (
                        <FolderCog className="size-4 text-muted-foreground" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-base leading-5">{providerName}</div>
                      <div className="mt-2 truncate text-muted-foreground text-sm leading-5">
                        {t('settings.provider.api_key.label')}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </Scrollbar>
        </TabsContent>
      )}

      <TabsContent value="mine" className={catalogPanelClassName}>
        <McpServersList variant="catalog" showTitle={false} search={search} showAdd={false} />
      </TabsContent>

      {/* MEA：服务商入口停用后不挂载详情弹窗，原逻辑保留。 */}
      {showExtendedCatalog && (
        <Dialog open={Boolean(selectedProvider)} onOpenChange={(open) => !open && setSelectedProvider(null)}>
          <DialogContent
            size="xl"
            showCloseButton={false}
            className="max-h-[80vh] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0">
            {selectedProvider && (
              <>
                <DialogTitle className="sr-only">{getProviderDisplayName(selectedProvider, t)}</DialogTitle>
                <McpProviderSettings
                  provider={selectedProvider}
                  existingServers={mcpServers}
                  onBack={() => setSelectedProvider(null)}
                />
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </Tabs>
  )
}
