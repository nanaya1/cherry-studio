import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import McpCatalog from '@renderer/pages/settings/McpSettings/McpCatalog'
import { McpServerAddMenu } from '@renderer/pages/settings/McpSettings/McpServerAddMenu'
import SkillsConnectorsPage from '@renderer/pages/workspace/SkillsConnectorsPage'

function SkillsConnectorsRoute() {
  const { t } = useTranslation()
  return (
    <SkillsConnectorsPage
      connectorView={(search) => <McpCatalog search={search} />}
      connectorActions={<McpServerAddMenu isCatalog label={t('settings.mcp.addConnector')} />}
    />
  )
}

export const Route = createFileRoute('/app/skills-connectors')({
  component: SkillsConnectorsRoute
})
