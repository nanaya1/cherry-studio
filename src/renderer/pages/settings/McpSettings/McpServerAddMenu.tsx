import { useNavigate } from '@tanstack/react-router'
import { ChevronDown, Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, MenuItem, MenuList, Popover, PopoverContent, PopoverTrigger } from '@cherrystudio/ui'
import { useMcpServers } from '@renderer/hooks/useMcpServer'
import { toast } from '@renderer/services/toast'
import type { CreateMcpServerDto } from '@shared/data/api/schemas/mcpServers'
import type { McpServer } from '@shared/data/types/mcpServer'

import AddMcpServerModal from './AddMcpServerModal'
import QuickCreateMcpServerDialog from './QuickCreateMcpServerDialog'

type ImportMethod = 'json' | 'dxt' | 'mcpb'

export function McpServerAddMenu({ isCatalog, label }: { isCatalog: boolean; label: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { mcpServers, addMcpServer } = useMcpServers()
  const [isAddModalVisible, setIsAddModalVisible] = useState(false)
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false)
  const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false)
  const [modalType, setModalType] = useState<ImportMethod>('json')

  const handleQuickCreate = useCallback(
    async (dto: CreateMcpServerDto) => {
      const newServer = await addMcpServer(dto)
      // 连接器目录内创建后继续停留在当前页面；设置页保留原编辑跳转。
      if (!isCatalog) {
        void navigate({ to: `/settings/mcp/settings/${newServer.id}` })
      }
      toast.success(t('settings.mcp.addSuccess'))
    },
    [addMcpServer, isCatalog, navigate, t]
  )

  const handleAddServerSuccess = useCallback(
    async (dtos: CreateMcpServerDto[]): Promise<McpServer[]> => {
      const created: McpServer[] = []
      for (const dto of dtos) {
        created.push(await addMcpServer(dto))
      }
      setIsAddModalVisible(false)
      toast.success(t('settings.mcp.addSuccess'))
      return created
    },
    [addMcpServer, t]
  )

  const handleManualAdd = useCallback(() => {
    setIsAddMenuOpen(false)
    setIsQuickCreateOpen(true)
  }, [])

  const handleImport = useCallback((importMethod: ImportMethod) => {
    setIsAddMenuOpen(false)
    setModalType(importMethod)
    setIsAddModalVisible(true)
  }, [])

  const addServerMenu = (
    <Popover open={isAddMenuOpen} onOpenChange={setIsAddMenuOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm">
          <Plus className="size-3" />
          {label}
          <ChevronDown className="size-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-auto p-1">
        <MenuList className="gap-1">
          <MenuItem label={t('settings.mcp.addServer.create')} onClick={handleManualAdd} />
          <MenuItem label={t('settings.mcp.addServer.importFrom.json')} onClick={() => handleImport('json')} />
          <MenuItem label={t('settings.mcp.addServer.importFrom.dxt')} onClick={() => handleImport('dxt')} />
          <MenuItem label={t('settings.mcp.addServer.importFrom.mcpb')} onClick={() => handleImport('mcpb')} />
        </MenuList>
      </PopoverContent>
    </Popover>
  )

  return (
    <>
      {addServerMenu}
      <QuickCreateMcpServerDialog
        open={isQuickCreateOpen}
        onOpenChange={setIsQuickCreateOpen}
        existingServers={mcpServers}
        onCreate={handleQuickCreate}
      />

      <AddMcpServerModal
        visible={isAddModalVisible}
        onClose={() => setIsAddModalVisible(false)}
        onSuccess={handleAddServerSuccess}
        existingServers={mcpServers} // 傳遞現有的伺服器列表
        initialImportMethod={modalType}
      />
    </>
  )
}
