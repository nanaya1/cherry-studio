// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@cherrystudio/ui', async (importOriginal) => importOriginal())

const { orgSessionMock } = vi.hoisted(() => ({
  orgSessionMock: { authMode: 'management-exchange' }
}))

type MockSkillController = {
  gridProps: {
    onOpenSkillMarketplace: () => void
    onOpenSystemSkills: () => void
    onCreate: (type: string) => void
  }
  dialogs: {
    skillMarketplaceOpen: boolean
    systemSkillOpen: boolean
    skillImportOpen: boolean
  }
}

vi.mock('@renderer/components/resourceCatalog/catalog', () => ({
  RecommendedSkillCatalogView: ({ search, onViewInstalled }: { search: string; onViewInstalled: () => void }) => (
    <div>
      recommended skills: {search}
      <button type="button" onClick={onViewInstalled}>
        resolve conflict
      </button>
    </div>
  ),
  // 页面「组织」二级 tab 引用了该导出，整体 mock 必须提供（缺了会整树渲染崩溃）
  OrgSkillCatalogView: ({ search }: { search: string }) => <div>org skills: {search}</div>,
  SkillCatalogDialogs: ({ controller }: { controller: MockSkillController }) => (
    <div>
      skill dialogs: {controller.dialogs.skillMarketplaceOpen ? 'marketplace' : ''}
      {controller.dialogs.systemSkillOpen ? 'system' : ''}
      {controller.dialogs.skillImportOpen ? 'import' : ''}
    </div>
  ),
  SkillCatalogHeaderActions: ({ controller }: { controller: MockSkillController }) => (
    <div>
      <button type="button" onClick={controller.gridProps.onOpenSkillMarketplace}>
        marketplace
      </button>
      <button type="button" onClick={controller.gridProps.onOpenSystemSkills}>
        system
      </button>
      <button type="button" onClick={() => controller.gridProps.onCreate('skill')}>
        import
      </button>
    </div>
  ),
  SkillCatalogView: ({ showDialogs }: { showDialogs?: boolean }) => (
    <div>installed skills: {showDialogs === false ? 'shared dialogs' : 'own dialogs'}</div>
  )
}))

vi.mock('@renderer/hooks/useOrgAccountSession', () => ({
  useOrgAccountSession: () => ({ status: { phase: 'signed-in', authMode: orgSessionMock.authMode } })
}))

vi.mock('@renderer/hooks/resourceCatalog', () => ({
  useResourceCatalogController: () => {
    const [search, onSearchChange] = useState('')
    const [skillMarketplaceOpen, setSkillMarketplaceOpen] = useState(false)
    const [systemSkillOpen, setSystemSkillOpen] = useState(false)
    const [skillImportOpen, setSkillImportOpen] = useState(false)
    return {
      gridProps: {
        search,
        onSearchChange,
        allResources: [{ type: 'skill' }, { type: 'skill' }, { type: 'assistant' }],
        onOpenSkillMarketplace: () => setSkillMarketplaceOpen(true),
        onOpenSystemSkills: () => setSystemSkillOpen(true),
        onCreate: () => setSkillImportOpen(true)
      },
      dialogs: { skillMarketplaceOpen, systemSkillOpen, skillImportOpen }
    }
  }
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        'workspace.skillsConnectors.title': 'Skills & Connectors',
        'settings.skills.title': 'Skills',
        'workspace.resources.connectors': 'Connectors',
        'workspace.resources.connectorsDescription': 'Manage existing connectors.',
        'settings.mcp.discover': 'Discover',
        'workspace.skillsConnectors.mySkills': 'My Skills',
        'workspace.skill_catalog.recommended': 'Recommended skills',
        'settings.mcp.publicConnectors': 'Shared by Company'
      })[key] ?? key
  })
}))

import SkillsConnectorsPage from './SkillsConnectorsPage'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  orgSessionMock.authMode = 'management-exchange'
})

describe('SkillsConnectorsPage', () => {
  it('Java账号可切换公共技能目录且保留推荐搜索和我的安装入口', async () => {
    orgSessionMock.authMode = 'management-java'
    const user = userEvent.setup()
    render(<SkillsConnectorsPage connectorView={(search) => <div>connector catalog {search}</div>} />)
    await user.type(screen.getByPlaceholderText('library.toolbar.search_placeholder'), '周报')
    await user.click(screen.getByRole('tab', { name: 'Shared by Company' }))
    expect(screen.getByText('org skills: 周报')).toBeVisible()
    expect(screen.getByRole('tab', { name: 'My Skills' })).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Recommended skills' }))
    expect(screen.getByText('recommended skills: 周报')).toBeVisible()
  })
  it('shows only Recommended under Discover outside a Java session', () => {
    orgSessionMock.authMode = 'management-oauth'
    render(<SkillsConnectorsPage connectorView={(search) => <div>connector catalog {search}</div>} />)

    expect(screen.getByRole('tab', { name: 'Recommended skills', selected: true })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'Shared by Company' })).not.toBeInTheDocument()
    expect(screen.getByText('recommended skills:')).toBeVisible()
  })

  it('shows recommended skills by default and preserves access to installed skills', async () => {
    const user = userEvent.setup()
    render(
      <SkillsConnectorsPage
        connectorView={(search) => <div>connector catalog {search}</div>}
        connectorActions={<button>Add connector</button>}
      />
    )

    expect(screen.getByRole('tab', { name: 'Skills' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Recommended skills', selected: true })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'Shared by Company' })).not.toBeInTheDocument()
    expect(screen.getByText('recommended skills:')).toBeVisible()

    await user.type(screen.getByPlaceholderText('library.toolbar.search_placeholder'), '周报')
    expect(screen.getByText('recommended skills: 周报')).toBeVisible()
    expect(screen.getByText('skill dialogs:')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'My Skills' })).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'My Skills' }))
    expect(screen.getByText('installed skills: shared dialogs')).toBeVisible()
    expect(screen.getByPlaceholderText('library.toolbar.search_placeholder')).toHaveValue('周报')
    expect(screen.getByRole('button', { name: 'import' })).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Discover' }))

    await user.click(screen.getByRole('button', { name: 'marketplace' }))
    expect(screen.getByText(/skill dialogs: marketplace/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'system' }))
    expect(screen.getByText(/skill dialogs: marketplacesystem/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'import' }))
    expect(screen.getByText(/skill dialogs: marketplacesystemimport/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'resolve conflict' }))
    expect(screen.getByText('installed skills: shared dialogs')).toBeVisible()
    expect(screen.queryByText('installed skill actions')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Skills' })).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'Discover' }))
    expect(screen.getByText('recommended skills: 周报')).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'Connectors' }))
    expect(screen.getByText('connector catalog 周报')).toBeVisible()
    expect(screen.getByPlaceholderText('library.toolbar.search_placeholder')).toHaveValue('周报')
    expect(screen.getByRole('button', { name: 'Add connector' })).toBeVisible()
  })
})
