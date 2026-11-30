import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProtocolMcpInstallRequest, ProtocolMcpServerInstall } from '@shared/data/types/mcpProtocolInstall'
import type { McpServer } from '@shared/data/types/mcpServer'
import { externalKnowledgeReference } from '@shared/utils/externalKnowledgeConnector'

import McpServersList from '../McpServersList'

const mocks = vi.hoisted(() => ({
  addMcpServer: vi.fn(),
  ipcRequest: vi.fn(),
  navigate: vi.fn(),
  pendingProtocolInstalls: [] as ProtocolMcpInstallRequest[],
  protocolInstallRequestId: 'request-1',
  refetch: vi.fn(),
  mcpServers: [] as McpServer[]
}))

vi.mock('@cherrystudio/ui', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    useDndReorder: () => ({ onSortEnd: vi.fn() })
  }
})

vi.mock('@renderer/hooks/useMcpServer', () => ({
  useMcpServers: () => ({
    // mcpServers: [],
    mcpServers: mocks.mcpServers,
    addMcpServer: mocks.addMcpServer,
    reorderMcpServers: vi.fn(),
    refetch: mocks.refetch
  })
}))

vi.mock('@renderer/ipc', () => ({
  ipcApi: { request: mocks.ipcRequest }
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useMatches: () => [
    {
      routeId: '/settings/mcp/servers',
      search: { protocolInstallRequestId: mocks.protocolInstallRequestId }
    }
  ],
  getRouteApi: () => ({
    useSearch: () => ({ protocolInstallRequestId: mocks.protocolInstallRequestId })
  })
}))

vi.mock('@renderer/components/CollapsibleSearchBar', () => ({ default: () => null }))
vi.mock('@renderer/pages/settings/DependenciesSettings/EnvironmentDependencies', () => ({ default: () => null }))
vi.mock('../AddMcpServerModal', () => ({ default: () => null }))
vi.mock('../QuickCreateMcpServerDialog', () => ({
  default: ({ open, onCreate }: { open: boolean; onCreate: (dto: { name: string }) => Promise<void> }) =>
    open ? (
      <button type="button" onClick={() => void onCreate({ name: 'created-server' })}>
        quick-create-server
      </button>
    ) : null
}))
// vi.mock('../McpServerCard', () => ({ default: () => null }))
vi.mock('../McpServerCard', () => ({ default: ({ server }: { server: McpServer }) => <div>{server.name}</div> }))

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<object>()
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key })
  }
})

const protocolServers: ProtocolMcpServerInstall[] = [
  {
    name: 'first-server',
    type: 'stdio',
    command: 'npx',
    installSource: 'protocol',
    isActive: false,
    isTrusted: false,
    installedAt: 1
  },
  {
    name: 'second-server',
    type: 'stdio',
    command: 'uvx',
    installSource: 'protocol',
    isActive: false,
    isTrusted: false,
    installedAt: 2
  }
]

describe('McpServersList catalog filters', () => {
  it('外部知识库不重复进入我的MCP，普通手动项仍可见', () => {
    mocks.ipcRequest.mockResolvedValue([])
    const base = {
      id: 'manual',
      name: '手动MCP',
      type: 'streamableHttp',
      isActive: false,
      createdAt: '',
      updatedAt: '',
      sortOrder: 0
    } as McpServer
    mocks.mcpServers = [
      base,
      {
        ...base,
        id: 'external',
        name: '外部实例',
        reference: externalKnowledgeReference({
          issuerId: 'server-a',
          userId: '7',
          tenantId: '9',
          instanceId: '11111111-1111-4111-8111-111111111111'
        })
      }
    ]
    render(<McpServersList variant="catalog" showTitle={false} />)
    expect(screen.getByText('手动MCP')).toBeVisible()
    expect(screen.queryByText('外部实例')).not.toBeInTheDocument()
    mocks.mcpServers = []
  })
  it('hides transport and builtin filters from My MCP while preserving status filters', async () => {
    mocks.pendingProtocolInstalls = []
    mocks.ipcRequest.mockResolvedValue([])
    render(<McpServersList variant="catalog" showTitle={false} />)

    await waitFor(() => expect(mocks.ipcRequest).toHaveBeenCalledWith('mcp.protocol_install.list_pending'))
    expect(screen.getByRole('tab', { name: 'models.all' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'common.enabled' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'library.config.tools.inactive_badge' })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'STDIO' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'SSE' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'settings.mcp.types.streamableHttp' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'settings.mcp.builtinServers' })).not.toBeInTheDocument()
  })
})

describe('McpServersList quick create', () => {
  beforeEach(() => {
    mocks.addMcpServer.mockResolvedValue({ id: 'created-server-id', name: 'created-server' })
    mocks.ipcRequest.mockResolvedValue([])
  })

  it('stays on the connector catalog after creating a server', async () => {
    const user = userEvent.setup()
    render(<McpServersList variant="catalog" />)

    await user.click(screen.getByRole('button', { name: 'common.add' }))
    // await user.click(screen.getByRole('menuitem', { name: 'settings.mcp.addServer.create' }))
    await user.click(screen.getByRole('button', { name: 'settings.mcp.addServer.create' }))
    await user.click(screen.getByRole('button', { name: 'quick-create-server' }))

    await waitFor(() => expect(mocks.addMcpServer).toHaveBeenCalledWith({ name: 'created-server' }))
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})

describe('McpServersList protocol install', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.protocolInstallRequestId = 'request-1'
    mocks.pendingProtocolInstalls = [{ requestId: 'request-1', servers: protocolServers }]
    mocks.ipcRequest.mockImplementation(async (route: string, input?: { requestId: string }) => {
      if (route === 'mcp.protocol_install.list_pending') {
        return mocks.pendingProtocolInstalls
      }

      const request = mocks.pendingProtocolInstalls.find(({ requestId }) => requestId === input?.requestId)
      if (route === 'mcp.protocol_install.install') {
        if (!request) throw new Error('request not found')
        mocks.pendingProtocolInstalls = mocks.pendingProtocolInstalls.filter(
          ({ requestId }) => requestId !== input?.requestId
        )
        return request.servers.map((server) => ({ ...server, id: `${server.name}-id` }))
      }

      if (route === 'mcp.protocol_install.cancel') {
        mocks.pendingProtocolInstalls = mocks.pendingProtocolInstalls.filter(
          ({ requestId }) => requestId !== input?.requestId
        )
        return undefined
      }

      throw new Error(`unexpected route: ${route}`)
    })
    mocks.refetch.mockResolvedValue(undefined)
  })

  it('waits for install confirmation, creates in order, and requests run confirmation for the last server', async () => {
    const user = userEvent.setup()
    render(<McpServersList />)

    expect(await screen.findByText('first-server')).toBeInTheDocument()
    expect(screen.getByText('second-server')).toBeInTheDocument()
    expect(mocks.ipcRequest).toHaveBeenCalledWith('mcp.protocol_install.list_pending')

    await user.click(screen.getByRole('button', { name: 'settings.mcp.install' }))

    await waitFor(() =>
      expect(mocks.ipcRequest).toHaveBeenCalledWith('mcp.protocol_install.install', { requestId: 'request-1' })
    )
    expect(mocks.refetch).toHaveBeenCalledOnce()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/settings/mcp/settings/$serverId',
      params: { serverId: 'second-server-id' },
      search: { autoEnable: 'true' }
    })
  })

  it('restores a pending request after remount and removes it only after cancellation', async () => {
    const user = userEvent.setup()
    const view = render(<McpServersList />)

    expect(await screen.findByText('first-server')).toBeInTheDocument()
    view.unmount()
    render(<McpServersList />)
    expect(await screen.findByText('first-server')).toBeInTheDocument()
    expect(mocks.ipcRequest.mock.calls.filter(([route]) => route === 'mcp.protocol_install.list_pending')).toHaveLength(
      2
    )

    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    await waitFor(() =>
      expect(mocks.ipcRequest).toHaveBeenCalledWith('mcp.protocol_install.cancel', { requestId: 'request-1' })
    )
    expect(screen.queryByText('first-server')).not.toBeInTheDocument()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('keeps a new request queued until the current install completes', async () => {
    const user = userEvent.setup()
    let resolveInstall!: (servers: McpServer[]) => void
    const installRequest = new Promise<McpServer[]>((resolve) => {
      resolveInstall = resolve
    })
    const request = mocks.ipcRequest.getMockImplementation()!
    mocks.ipcRequest.mockImplementation((route: string, input?: { requestId: string }) =>
      route === 'mcp.protocol_install.install' ? installRequest : request(route, input)
    )

    const view = render(<McpServersList />)
    expect(await screen.findByText('first-server')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'settings.mcp.install' }))

    mocks.pendingProtocolInstalls = [
      ...mocks.pendingProtocolInstalls,
      {
        requestId: 'request-2',
        servers: [
          {
            name: 'queued-server',
            type: 'stdio',
            command: 'node',
            installSource: 'protocol',
            isActive: false,
            isTrusted: false,
            installedAt: 3
          }
        ]
      }
    ]
    mocks.protocolInstallRequestId = 'request-2'
    view.rerender(<McpServersList />)

    await waitFor(() =>
      expect(
        mocks.ipcRequest.mock.calls.filter(([route]) => route === 'mcp.protocol_install.list_pending')
      ).toHaveLength(2)
    )
    expect(screen.queryByText('queued-server')).not.toBeInTheDocument()

    mocks.pendingProtocolInstalls = mocks.pendingProtocolInstalls.filter(({ requestId }) => requestId !== 'request-1')
    await act(async () => resolveInstall(protocolServers.map((server) => ({ ...server, id: `${server.name}-id` }))))

    expect(await screen.findByText('queued-server')).toBeInTheDocument()
    expect(mocks.navigate).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({
        to: '/settings/mcp/settings/$serverId',
        params: { serverId: 'second-server-id' },
        search: { autoEnable: 'true' }
      })
    )
  })
})
